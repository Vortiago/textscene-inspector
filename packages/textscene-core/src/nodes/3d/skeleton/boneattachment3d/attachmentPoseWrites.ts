import {
  affineInverseTransform3D,
  identityTransform3D,
  relativeTransform3D,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { HARNESS_CAPTURE, replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { physicsTicksThrough, type PhysicsClock } from '../../../../godot/scene/physicsTicks.js';
import { nodesAMoveReaches } from '../../../shared/remotetransform/relayTree.js';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry.js';
import { liveGlobalTransform3D } from '../../../../r3f/liveGlobalTransform.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import {
  layeredPatches,
  patchedNode,
  type NodePatch,
  type NodePatches,
  type PatchLookup,
} from '../../../../r3f/nodePatch.js';
import { perObject } from '../../../../utils/perObject.js';
import { parentPathOf } from '../../../../utils/nodePath.js';
import { parseOptionalInt } from '../../../../parser/valueParsers.js';
import { ProcessMode } from '../../../../godot/scene/node.js';
import { warnOnce } from '../../../../utils/warnOnce.js';
import type { Skeleton3DProperties } from '../../skeleton3d/types.js';
import type { SampledSkeleton } from '../../skeleton3d/poseSample.js';
import { sameData } from '../../../../utils/sameData.js';
import { externalBoneSeat, seatParent } from './attachmentSeatSpace.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import {
  animationPass,
  applyModifiers,
  type AnimatedPose,
  type BonePoses,
} from '../../skeleton3d/skeletonPose.js';
import { modifiersOf, type Modifiers } from '../../skeleton3d/sceneModifiers.js';
import type { AttachmentBinding } from './attachmentBindings.js';
import type { LoadedSkeletonPose } from './loadedSkeletonPose.js';

interface Connection {
  path: string;
  bone: number;
  order: number;
  processMode: number;
  write?: (placed: PatchLookup) => Transform3D;
  local: (pose: Transform3D, placed: PatchLookup) => Transform3D;
}

interface CarriedDriver {
  target: string;
  write(pose: BonePoses, seats: NodePatches): void;
}

export interface AttachmentFrame {
  driven: boolean;
  release(active: Map<string, NodePatch>): void;
  carried: readonly CarriedDriver[];
  sample(
    raw: AnimatedPose | undefined,
    incoming: Iterable<CarriedDriver>,
    active: Map<string, NodePatch>
  ): SampledSkeleton;
  drawn: BonePoses;
  modifiers: Modifiers;
  seats: NodePatches;
}

// scene_tree.cpp:631-652,701-721. Adjacent transform flushes with no deferred skeleton
// update between them cannot advance an attachment a second time.
const updatesThroughCapture = perObject(
  (clock: PhysicsClock) =>
    HARNESS_CAPTURE.frame + 1 + physicsTicksThrough(HARNESS_CAPTURE.frame, HARNESS_CAPTURE.fixedFps, clock)
);

/** Node::_can_process uses the nearest process owner; the root defaults to pausable (node.cpp:906-933). */
function processModeOf(tree: LiveTree, path: string): number {
  for (let at: string | null = path; at; at = parentPathOf(at)) {
    const mode = parseOptionalInt(tree.at(at)?.step.node.rawProperties.process_mode);
    if (mode !== undefined && mode !== ProcessMode.PROCESS_MODE_INHERIT) return mode;
  }
  return ProcessMode.PROCESS_MODE_PAUSABLE;
}

/** The transform a listener takes, in its own space at the moment the skeleton calls it. */
function connectionFor(
  tree: LiveTree,
  path: string,
  skeleton: string,
  binding: AttachmentBinding,
  bone: number,
  properties: Node3DProperties
): Connection {
  const globalAt = (path: string, placed: PatchLookup) =>
    liveGlobalTransform3D(tree, path, placed) ?? identityTransform3D();
  const parent = seatParent(path, properties.top_level);
  const local = properties.transform ?? identityTransform3D();
  return {
    path,
    bone,
    order: binding.connectedBeforeEntry ?? Infinity,
    processMode: binding.overridePose ? processModeOf(tree, path) : ProcessMode.PROCESS_MODE_INHERIT,
    write: binding.overridePose
      ? (placed) =>
          binding.external ? relativeTransform3D(globalAt(path, placed), globalAt(skeleton, placed)) : local
      : undefined,
    local: binding.external
      ? (pose, placed) =>
          externalBoneSeat(
            pose,
            globalAt(skeleton, placed),
            parent ? affineInverseTransform3D(globalAt(parent, placed)) : null
          ).local
      : (pose) => pose,
  };
}

function ride(connection: Connection, pose: BonePoses, seats: Map<string, NodePatch>, placed: PatchLookup) {
  seats.set(connection.path, { transform: connection.local(pose.globalPose(connection.bone), placed) });
}

/** `skeleton_updated` visits connections in order. The default paused tree keeps each
 * driver's override dirty from entry. Playing a clip clears it in the internal process. */
function dispatch(
  connections: readonly Connection[],
  pose: BonePoses,
  seats: Map<string, NodePatch>,
  placed: PatchLookup,
  phase: 'entry' | 'paused' | 'playing',
  onPausedRide?: (connection: Connection) => void,
  persist?: (bone: number, transform: Transform3D) => void
) {
  for (const connection of connections) {
    if (connection.write) {
      const mode = connection.processMode;
      if (
        phase === 'entry' ||
        (mode !== ProcessMode.PROCESS_MODE_ALWAYS &&
          mode !==
            (phase === 'paused' ? ProcessMode.PROCESS_MODE_WHEN_PAUSED : ProcessMode.PROCESS_MODE_PAUSABLE))
      )
        continue;
      const target = connection.write(placed);
      pose.setGlobalPose(connection.bone, target);
      persist?.(connection.bone, target);
    } else {
      ride(connection, pose, seats, placed);
      onPausedRide?.(connection);
    }
  }
}

interface Rig {
  link: LiveLink;
  loaded: LoadedSkeletonPose;
  connections: Connection[];
}

export function writeAttachmentPoses(
  tree: LiveTree,
  patches: NodePatches,
  bindings: ReadonlyMap<string, AttachmentBinding>,
  rigAt: (skeleton: LiveLink) => LoadedSkeletonPose,
  driven: ReadonlySet<string>,
  externalDriver: boolean
) {
  const seats = new Map<string, NodePatch>();
  const placed = layeredPatches(patches, seats);
  const rigs = new Map<string, Rig>();
  const drivers = new Map<string, () => Rig>();
  const driverAt = new Map<string, CarriedDriver>();
  // A modifier on a driven rig can read a follower in a different branch.
  const readsScene =
    externalDriver ||
    [...driven].some((path) =>
      tree
        .fold<void, boolean>(
          undefined,
          (child) => !!nodeComponentRegistry.poseModifierOf(child.step.node.type),
          tree.at(path)!
        )
        .includes(true)
    );
  for (const [path, binding] of bindings) {
    const { skeleton, heldLocal } = binding;
    if (!readsScene && (!skeleton || !driven.has(skeleton.path))) continue;
    if (heldLocal) seats.set(path, { transform: heldLocal });
    if (!skeleton) continue;
    const loaded = rigAt(skeleton);
    const bone = typeof binding.bone === 'string' ? loaded.findBone(binding.bone) : binding.bone;
    if (loaded.nameAt(bone) === undefined) continue;
    const rig = rigs.get(skeleton.path) ?? { link: skeleton, loaded, connections: [] };
    rigs.set(skeleton.path, rig);
    const properties = patchedNode(tree.at(path)!.step.node, placed.get(path)).properties as Node3DProperties;
    const connection = connectionFor(tree, path, skeleton.path, binding, bone, properties);
    rig.connections.push(connection);
    const { write } = connection;
    if (write) {
      const notify = () => {
        loaded.setGlobalPose(bone, write(placed));
        return rig;
      };
      if (binding.connectedBeforeEntry === undefined) notify();
      drivers.set(path, notify);
      driverAt.set(path, {
        target: skeleton.path,
        write(poses, active) {
          poses.setGlobalPose(bone, write(layeredPatches(placed, active)));
        },
      });
    } else {
      ride(connection, loaded.poses, seats, placed);
    }
  }

  const view = {
    typeOf: (link: LiveLink) => link.step.node.type,
    rawPropertiesOf: (link: LiveLink) => link.step.node.rawProperties,
    childrenOf: (link: LiveLink) => tree.fold<void, LiveLink>(undefined, (child) => child, link),
  };
  const carried = perObject((connection: Connection) =>
    externalDriver
      ? nodesAMoveReaches(view, tree.at(connection.path)!, 'Node3D')
          .map((link) => link.path)
          .filter((path) => drivers.has(path))
      : []
  );
  const frames = new Map<string, AttachmentFrame>();
  const pending = new Set(drivers.keys());
  const update = (rig: Rig, phase: 'entry' | 'paused') => {
    const modifiers = modifiersOf(rig.link, tree, placed);
    const drawn = rig.loaded.afterModifiers(modifiers.edits);
    dispatch(
      rig.connections,
      drawn,
      seats,
      placed,
      phase,
      (connection) => {
        for (const path of carried(connection)) pending.add(path);
      },
      modifiers.nodes.length ? undefined : (bone, target) => rig.loaded.setGlobalPose(bone, target)
    );
    const frame = frames.get(rig.link.path);
    if (frame) {
      frame.drawn = drawn;
      frame.modifiers = modifiers;
      return;
    }
    frames.set(rig.link.path, {
      drawn,
      modifiers,
      seats,
      driven: driven.has(rig.link.path),
      release(active) {
        for (const connection of rig.connections) active.delete(connection.path);
      },
      carried: rig.connections
        .filter((c) => !c.write)
        .flatMap((c) => carried(c).map((path) => driverAt.get(path)!)),
      sample(raw, incoming, active) {
        const poses = rig.loaded.afterModifiers([]);
        for (const driver of incoming) driver.write(poses, active);
        if (raw) {
          const { motionScale } = rig.link.step.node.properties as Skeleton3DProperties;
          animationPass(raw, motionScale, (name) =>
            warnOnce(
              rig.link.step.node,
              name,
              `[AnimationPlayer] the Skeleton3D at ${rig.link.path} has no bone "${name}", so its track binds nothing`
            )
          ).edit(poses);
        }
        const sampled = layeredPatches(placed, active);
        const modifiers = this.modifiers.reads.length ? modifiersOf(rig.link, tree, sampled) : this.modifiers;
        applyModifiers(poses, modifiers.edits);
        if (poses.didWrite) dispatch(rig.connections, poses, active, sampled, 'playing');
        const locals = new Map<string, Transform3D>();
        for (const connection of rig.connections) {
          const local = (active.get(connection.path) ?? seats.get(connection.path))?.transform;
          if (!connection.write && local) locals.set(connection.path, local as Transform3D);
        }
        return { drawn: poses, local: (path) => locals.get(path) };
      },
    });
  };
  for (const rig of rigs.values()) {
    rig.connections.sort((a, b) => a.order - b.order);
    update(rig, 'entry');
  }

  // A queued transform dirties its skeleton even at an identical position. Each
  // dirty rig updates once, including its modifiers, before the next notification.
  const flush = () => {
    const entered = [...pending];
    pending.clear();
    const dirty = new Set<Rig>();
    replayTransformFlushes(entered, 1, (path) => dirty.add(drivers.get(path)!()));
    return dirty;
  };
  const rigStates = new Map<Rig, unknown>();
  let previous: unknown;
  let waves = 0;
  while (pending.size) {
    const dirty = flush();
    for (const rig of dirty) update(rig, waves === 0 ? 'entry' : 'paused');
    if (!pending.size) break;
    for (const rig of dirty) {
      rigStates.set(rig, [
        rig.loaded.poses.poseTransforms(),
        [...(rig.loaded.result()?.globals ?? [])],
        frames.get(rig.link.path)!.drawn.poseTransforms(),
      ]);
    }
    const checkpoint = [waves > 0, [...pending], [...seats], [...rigStates.values()]];
    if (sameData(previous, checkpoint)) break;
    previous = checkpoint;
    if (
      ++waves >= HARNESS_CAPTURE.frame + 1 &&
      waves >= updatesThroughCapture(tree.ctx.project.physicsClock)
    ) {
      // The last transform flush changes the persistent file pose after skin and riders were sampled.
      flush();
      break;
    }
  }
  return { seats, frames };
}
