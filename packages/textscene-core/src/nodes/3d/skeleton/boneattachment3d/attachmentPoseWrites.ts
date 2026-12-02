import {
  affineInverseTransform3D,
  identityTransform3D,
  relativeTransform3D,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { HARNESS_CAPTURE, replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { physicsTickCounter } from '../../../../godot/scene/physicsTicks.js';
import {
  liveRelayView,
  type relayRun,
  type AttachmentListeners,
} from '../../../shared/remotetransform/remoteTransforms.js';
import { nodesAMoveReaches } from '../../../shared/remotetransform/relayTree.js';
import { resolveLiteralOnLiveTree } from '../../../../r3f/nodePathUniqueNames.js';
import { liveGlobalTransform3D, nodesOnTheWayTo } from '../../../../r3f/liveGlobalTransform.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import {
  layeredPatches,
  patchedNode,
  type NodePatch,
  type NodePatches,
  type PatchLookup,
} from '../../../../r3f/nodePatch.js';
import { perObject } from '@textscene/utils/perObject';
import { parentPathOf } from '../../../../utils/nodePath.js';
import { parseOptionalInt } from '../../../../parser/valueParsers.js';
import { ProcessMode } from '../../../../godot/scene/node.js';
import type { SampledSkeleton } from '../../skeleton3d/poseSample.js';
import { sameData } from '../../../../utils/sameData.js';
import { externalBoneSeat, seatParent } from './attachmentSeatSpace.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import { applyModifiers, type AnimatedPose, type BonePoses } from '../../skeleton3d/skeletonPose.js';
import {
  boneTrackModifier,
  modifierNodesOf,
  modifiersOf,
  type Modifiers,
} from '../../skeleton3d/sceneModifiers.js';
import type { AttachmentBinding } from './attachmentBindings.js';
import type { LoadedSkeletonPose } from './loadedSkeletonPose.js';

interface Connection {
  path: string;
  bone: number;
  order: number;
  otherTarget?: string;
  addressedPose?: BonePoses;
  processMode: number;
  write?: (placed: PatchLookup) => Transform3D;
  local: (pose: Transform3D, placed: PatchLookup) => Transform3D;
}

export interface CarriedDriver {
  path: string;
  target: string;
  write(pose: BonePoses, seats: NodePatches): void;
}

type WriteOther = (path: string, bone: number, transform: Transform3D) => void;

export interface AttachmentFrame {
  playbackInputs(): unknown;
  otherTargets: readonly string[];
  filePose(): BonePoses;
  carried: readonly CarriedDriver[];
  notifications: readonly string[];
  relayTargets: readonly string[];
  relayObservers: readonly string[];
  relays?: ReturnType<typeof relayRun>;
  sample(
    persistent: BonePoses,
    active: Map<string, NodePatch>,
    raw?: AnimatedPose,
    writeOther?: WriteOther
  ): SampledSkeleton;
  drawn: BonePoses;
  modifiers: Modifiers;
  seats: NodePatches;
}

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
    order: binding.emitters?.get(binding.skeleton!) ?? Infinity,
    processMode: binding.overridePose ? processModeOf(tree, path) : ProcessMode.PROCESS_MODE_INHERIT,
    write: binding.overridePose
      ? (placed) =>
          binding.external
            ? relativeTransform3D(globalAt(path, placed), globalAt(skeleton, placed))
            : ((placed.get(path)?.transform as Transform3D | undefined) ?? local)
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
  const global = (connection.addressedPose ?? pose).globalPose(connection.bone);
  seats.set(connection.path, { transform: connection.local(global, placed) });
}

/** The internal process rearms drivers before their next ordered `skeleton_updated` callback. */
function dispatch(
  connections: readonly Connection[],
  pose: BonePoses,
  seats: Map<string, NodePatch>,
  placed: PatchLookup,
  phase: 'entry' | 'paused' | 'playing',
  onPausedRide?: (connection: Connection) => void,
  persist?: (bone: number, transform: Transform3D) => void,
  writeOther?: WriteOther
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
      if (connection.otherTarget) writeOther?.(connection.otherTarget, connection.bone, target);
      else {
        pose.setGlobalPose(connection.bone, target);
        persist?.(connection.bone, target);
      }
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
  drawn?: BonePoses;
  modifiers?: Modifiers;
}

export function writeAttachmentPoses(
  tree: LiveTree,
  patches: NodePatches,
  bindings: ReadonlyMap<string, AttachmentBinding>,
  rigAt: (skeleton: LiveLink) => LoadedSkeletonPose,
  driven: ReadonlySet<string>,
  order: {
    entered: ReadonlyMap<string, number>;
    ready: readonly LiveLink[];
    modified: ReadonlySet<string>;
    readsScene: boolean;
  },
  prepareRelays?: (listeners: AttachmentListeners) => ReturnType<typeof relayRun>
) {
  const seats = new Map<string, NodePatch>();
  const placed = layeredPatches(patches, seats);
  const rigs = new Map<string, Rig>();
  const rigFor = (link: LiveLink): Rig => {
    let rig = rigs.get(link.path);
    if (!rig) {
      rig = { link, loaded: rigAt(link), connections: [] };
      rigs.set(link.path, rig);
    }
    return rig;
  };
  const drivers = new Map<string, CarriedDriver & { notify(): Rig }>();
  // A modifier on a driven rig can read a follower in a different branch.
  const modifiersAt = perObject((link: LiveLink) => modifierNodesOf(link, tree));
  let externalDriver = false;
  for (const [path, { heldLocal }] of bindings) {
    if (heldLocal) seats.set(path, { transform: heldLocal });
  }
  for (const [path, binding] of bindings) {
    const { skeleton } = binding;
    if (!skeleton || (!order.readsScene && !driven.has(skeleton.path))) continue;
    const loaded = rigAt(skeleton);
    const bone = typeof binding.bone === 'string' ? loaded.findBone(binding.bone) : binding.bone;
    if (bone < 0 || (binding.overridePose && loaded.nameAt(bone) === undefined)) continue;
    const rig = rigFor(skeleton);
    const properties = patchedNode(tree.at(path)!.step.node, placed.get(path)).properties as Node3DProperties;
    const connection = connectionFor(tree, path, skeleton.path, binding, bone, properties);
    const { write } = connection;
    externalDriver ||= !!write && binding.external;
    if (!binding.boundBeforeEntry || binding.emitters?.has(skeleton)) rig.connections.push(connection);
    if (binding.emitters) {
      for (const [emitter, order] of binding.emitters) {
        if (emitter.path !== skeleton.path)
          rigFor(emitter).connections.push(
            write
              ? { ...connection, order, otherTarget: skeleton.path }
              : { ...connection, order, addressedPose: loaded.poses }
          );
      }
    }
    if (write) {
      const notify = () => {
        loaded.setGlobalPose(bone, write(placed));
        return rig;
      };
      if (!binding.boundBeforeEntry) notify();
      drivers.set(path, {
        path,
        notify,
        target: skeleton.path,
        write(poses, active) {
          poses.setGlobalPose(bone, write(layeredPatches(placed, active)));
        },
      });
    } else if (
      !binding.boundBeforeEntry &&
      (!binding.external || order.entered.get(skeleton.path)! < order.entered.get(path)!)
    ) {
      ride(connection, loaded.poses, seats, placed);
    }
  }

  const relays = prepareRelays?.({
    drivers: [...drivers.keys()].map((path) => tree.at(path)!),
    riders: [...rigs.values()].flatMap((rig) =>
      rig.connections.filter((c) => !c.write).map((c) => tree.at(c.path)!)
    ),
    seats,
  });
  const notificationsOf = perObject((connection: Connection) => {
    const link = tree.at(connection.path)!;
    if (relays) return relays.moved(link);
    return externalDriver
      ? nodesAMoveReaches(liveRelayView(tree), link, 'Node3D')
          .map((child) => child.path)
          .filter((path) => drivers.has(path))
      : [];
  });
  const pending = new Set(relays?.entered ?? drivers.keys());
  const signalled = new Set<Rig>();
  const writeOther: WriteOther = (path, bone, transform) => {
    const other = rigs.get(path)!;
    other.loaded.setGlobalPose(bone, transform);
    signalled.add(other);
  };
  const update = (rig: Rig, phase: 'entry' | 'paused') => {
    const nodes = modifiersAt(rig.link);
    const modifiers =
      !nodes.length && rig.modifiers ? rig.modifiers : modifiersOf(rig.link, tree, placed, nodes);
    const drawn = rig.loaded.afterModifiers(modifiers.edits);
    dispatch(
      rig.connections,
      drawn,
      seats,
      placed,
      phase,
      (connection) => {
        for (const path of notificationsOf(connection)) pending.add(path);
      },
      modifiers.nodes.length ? undefined : (bone, target) => rig.loaded.setGlobalPose(bone, target),
      writeOther
    );
    rig.drawn = drawn;
    rig.modifiers = modifiers;
  };
  // node.cpp:317-326, skeleton_3d.cpp:296-301,347
  for (const link of order.ready) {
    const rig = rigs.get(link.path) ?? (order.modified.has(link.path) ? rigFor(link) : undefined);
    if (!rig) continue;
    rig.connections.sort((a, b) => a.order - b.order);
    update(rig, 'entry');
  }

  const dirty = new Set<Rig>();
  const changed = new Set<Rig>();
  const states = new Map<Rig, unknown>();
  const notify = (path: string) => {
    const rig = drivers.get(path)!.notify();
    dirty.add(rig);
    changed.add(rig);
  };
  const flush = () => {
    if (!pending.size) return;
    const current = [...pending];
    pending.clear();
    const next = relays ? relays.flush(current, 1, notify) : replayTransformFlushes(current, 1, notify);
    for (const path of next) pending.add(path);
  };
  const checkpoint = () => {
    for (const rig of changed) {
      states.set(rig, [
        rig.loaded.poses.poseTransforms(),
        [...(rig.loaded.result()?.globals ?? [])],
        rig.drawn!.poseTransforms(),
      ]);
    }
    changed.clear();
    return [
      [...pending],
      [...dirty].map((rig) => rig.link.path),
      [...signalled].map((rig) => rig.link.path),
      [...seats],
      relays?.visualState(),
      [...states.values()],
    ];
  };
  let first = true;
  const ticks = physicsTickCounter(HARNESS_CAPTURE.fixedFps, tree.ctx.project.physicsClock);
  capture: for (let frame = 0; frame <= HARNESS_CAPTURE.frame; frame++) {
    const count = ticks();
    for (let step = 0; step <= count; step++) {
      const idle = step === count;
      const before = idle && !first ? checkpoint() : undefined;
      flush();
      for (const rig of signalled) dirty.add(rig);
      signalled.clear();
      for (const rig of dirty) {
        update(rig, first ? 'entry' : 'paused');
        changed.add(rig);
      }
      first = false;
      dirty.clear();
      for (const rig of signalled) changed.add(rig);
      flush();
      if (idle) {
        const after = before && checkpoint();
        const queued = pending.size > 0;
        flush();
        if (before && sameData(before, after) && (!queued || sameData(after, checkpoint()))) break capture;
      }
      if (!dirty.size && !signalled.size && !pending.size) break capture;
    }
  }
  // Clip routes use the final paused draw, including the last frame of a moving cycle.
  const frames = new Map<string, AttachmentFrame>();
  const sampledModifiers = new Map<string, Modifiers>();
  const affectedSeats = new Map<string, NodePatch>();
  for (const rig of rigs.values()) {
    if (!driven.size) {
      if (rig.modifiers!.nodes.length) sampledModifiers.set(rig.link.path, rig.modifiers!);
      continue;
    }
    const nodes = modifiersAt(rig.link);
    const notifications = rig.connections.filter((c) => !c.write).flatMap(notificationsOf);
    const route = relays?.route(notifications);
    const carried = (route?.drivers ?? notifications).map((path) => drivers.get(path)!);
    if (driven.has(rig.link.path) || carried.length) {
      for (const c of rig.connections) if (!c.write) affectedSeats.set(c.path, seats.get(c.path)!);
    }
    let inputs: unknown;
    frames.set(rig.link.path, {
      playbackInputs() {
        if (inputs) return inputs;
        const reads = this.modifiers.reads.map(({ modifierPath, target }) =>
          resolveLiteralOnLiveTree(modifierPath, target, tree)
        );
        const paths = new Set([
          rig.link.path,
          ...rig.connections.map((c) => c.path),
          ...this.carried.map((driver) => driver.path),
          ...(route?.sources ?? []),
          ...this.relayTargets,
          ...this.relayObservers,
          ...reads,
        ]);
        const transforms = new Map<string, unknown>();
        for (const path of paths)
          if (path) {
            for (const [at, node] of nodesOnTheWayTo(tree, path, placed)) {
              const { transform, top_level } = node.properties as Node3DProperties;
              transforms.set(at, [node.type, transform, top_level]);
            }
          }
        inputs = [
          rig.link.step.node.rawProperties.motion_scale,
          rig.connections.map((c) => [
            c.path,
            c.bone,
            c.processMode,
            !!c.write,
            c.otherTarget,
            bindings.get(c.path)?.external,
          ]),
          this.carried.map((driver) => [driver.path, driver.target]),
          this.modifiers.nodes.map((node) => [node.type, node.properties]),
          route?.sources.map((path) => [path, tree.at(path)!.step.node.properties]),
          this.relayTargets,
          this.relayObservers,
          reads,
          [...transforms],
        ];
        return inputs;
      },
      drawn: rig.drawn!,
      modifiers: rig.modifiers!,
      seats,
      filePose: () => rig.loaded.afterModifiers([]),
      otherTargets: rig.connections.flatMap((connection) => connection.otherTarget ?? []),
      notifications,
      carried,
      relayTargets: route?.targets ?? [],
      relayObservers: route?.observers ?? [],
      relays,
      sample(persistent, active, raw, writeOther) {
        if (raw) boneTrackModifier(rig.link, raw, rig.link.step.node).edit(persistent);
        const poses = persistent.copy();
        const sampled = layeredPatches(placed, active);
        const modifiers = this.modifiers.reads.length
          ? modifiersOf(rig.link, tree, sampled, nodes)
          : this.modifiers;
        applyModifiers(poses, modifiers.edits);
        if (poses.didWrite) {
          dispatch(
            rig.connections,
            poses,
            active,
            sampled,
            'playing',
            undefined,
            nodes.length ? undefined : (bone, target) => persistent.setGlobalPose(bone, target),
            writeOther
          );
        }
        persistent.didWrite = false;
        const locals = new Map<string, Transform3D>();
        for (const connection of rig.connections) {
          const local = sampled.get(connection.path)?.transform;
          if (!connection.write && local) locals.set(connection.path, local as Transform3D);
        }
        return { drawn: poses, locals };
      },
    });
  }
  return { seats, affectedSeats, frames, sampledModifiers, relays: relays?.finish() };
}
