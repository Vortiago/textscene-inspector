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
import { sameData } from '../../../../utils/sameData.js';
import { externalBoneSeat, seatParent } from './attachmentSeatSpace.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { modifiersOf, type Modifiers } from '../../skeleton3d/sceneModifiers.js';
import type { AttachmentBinding } from './attachmentBindings.js';
import type { LoadedSkeletonPose } from './loadedSkeletonPose.js';

interface Connection {
  path: string;
  bone: number;
  order: number;
  write?: (placed: PatchLookup) => Transform3D;
  local: (pose: Transform3D, placed: PatchLookup) => Transform3D;
}

export interface AttachmentFrame {
  drawn: BonePoses;
  modifiers: Modifiers;
  seats: NodePatches;
  play(seats: Map<string, NodePatch>, pose: BonePoses): void;
  modifiersUnder(seats: NodePatches): Modifiers;
}

// scene_tree.cpp:631-652,701-721. Adjacent transform flushes with no deferred skeleton
// update between them cannot advance an attachment a second time.
const updatesThroughCapture = perObject(
  (clock: PhysicsClock) =>
    HARNESS_CAPTURE.frame + 1 + physicsTicksThrough(HARNESS_CAPTURE.frame, HARNESS_CAPTURE.fixedFps, clock)
);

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
  onPausedRide?: (connection: Connection) => void
) {
  for (const connection of connections) {
    if (connection.write) {
      if (!onPausedRide) pose.setGlobalPose(connection.bone, connection.write(placed));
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
  const update = (rig: Rig) => {
    const modifiers = modifiersOf(rig.link, tree, placed);
    const drawn = rig.loaded.afterModifiers(modifiers.edits);
    dispatch(rig.connections, drawn, seats, placed, (connection) => {
      for (const path of carried(connection)) pending.add(path);
    });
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
      modifiersUnder(active) {
        return this.modifiers.reads.length
          ? modifiersOf(rig.link, tree, layeredPatches(placed, active))
          : this.modifiers;
      },
      play(active, pose) {
        dispatch(rig.connections, pose, active, layeredPatches(placed, active));
      },
    });
  };
  for (const rig of rigs.values()) {
    rig.connections.sort((a, b) => a.order - b.order);
    update(rig);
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
    for (const rig of dirty) update(rig);
    if (!pending.size) break;
    for (const rig of dirty) {
      rigStates.set(rig, [
        rig.loaded.poses.poseTransforms(),
        [...(rig.loaded.result()?.globals ?? [])],
        frames.get(rig.link.path)!.drawn.poseTransforms(),
      ]);
    }
    const checkpoint = [[...pending], [...seats], [...rigStates.values()]];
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
