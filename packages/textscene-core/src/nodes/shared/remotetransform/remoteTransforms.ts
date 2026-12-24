/**
 * The RemoteTransform pass. A RemoteTransform3D or RemoteTransform2D copies its own transform onto
 * the node its `remote_path` names (Godot's `_update_remote()`) each time a transform flush reaches
 * it. The pass replays the flushes up to one fixed frame, the one the `ref:godot` harness captures,
 * so a static render shows each target where that capture has it. The relay moves other nodes and
 * draws nothing itself, so ADR-0008 (what a node draws) does not govern it. It is a live scene pass
 * (ADR-0060), as Godot resolves the path with `get_node` on the live tree
 * (`remote_transform_3d.cpp:35-36`), across an instance border too. Measured on Godot 4.6.3.
 */

import type { BoneAttachment3DProperties } from '../../3d/skeleton/boneattachment3d/types.js';
import { parentPathOf, relativeTo } from '../../../utils/nodePath.js';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes.js';
import type { LiveLink, LiveTree } from '../../../r3f/liveSceneTree.js';
import { isTopLevelItem } from '../../../r3f/canvasPaintOrder.js';
import { passGlobals, type PassGlobals } from '../../../r3f/liveGlobalTransform.js';
import { resolveLiteralOnLiveTree } from '../../../r3f/nodePathUniqueNames.js';
import {
  NO_PATCHES,
  layeredPatches,
  type NodePatch,
  type NodePatches,
  type PatchLookup,
} from '../../../r3f/nodePatch.js';
import {
  affineInverseTransform3D,
  multiplyTransform3D,
  relativeTransform3D,
  sameTransform3D,
  identityTransform3D,
  type Transform3D,
} from '../../../godot/math/transform3d.js';
import {
  HARNESS_CAPTURE,
  replayTransformFlushes,
  transformFlushesThrough,
  type QueueTransformChange,
} from '../../../godot/scene/transformFlushes.js';
import type { PhysicsClock } from '../../../godot/scene/physicsTicks.js';
import { perObject } from '@textscene/utils/perObject';
import { PushHistory } from './pushHistory.js';
import { moveTarget, type Push } from './relayPush.js';
import { flagsAnyPart, type RelayClass } from './relayRules.js';
import { childrenAMoveCarries, nodesAMoveReaches, relayOf, type RelayTreeView } from './relayTree.js';

export type MixerLocal = (path: string, base: Transform3D) => Transform3D | undefined;

/** A local set on the target, or the extra parent transform needed to draw a lagging visual. */
export interface RelayLocal {
  transform: Transform3D;
  correction: boolean;
  release?: (base: Transform3D) => Transform3D | undefined;
}

/** Where the RemoteTransform pass leaves the nodes of a tree, by live path. */
export interface RelayPoses {
  /** The properties each relay pushes onto its target: the node's own pose. */
  readonly placed: NodePatches;
  /**
   * The transforms render lays over `placed`: a mesh that draws behind its node, as Godot's renderer
   * holds the pose its last notification gave it, and each node below it that is no mesh, so it
   * still stands at its own pose. The node's properties never hold them.
   */
  readonly drawn: NodePatches;
}

const NO_POSES: RelayPoses = { placed: new Map(), drawn: new Map() };

/**
 * Where the relays of `tree` leave its nodes. Godot pushes a relay each time a transform flush
 * reaches it (`remote_transform_3d.cpp:118-126`, `remote_transform_2d.cpp:127-136`), and a push
 * queues every relay its target carries, so the pass replays the flushes to the `ref:godot` harness
 * frame. A relay cycle takes the pose of that frame. `relayOf` says which targets Godot refuses.
 * `solvedBones` gives the bones a modification stack moves (`skeleton_2d.cpp:786-796`). A push reads
 * them under `placed`, which never holds them, and the pass asks for them only when a 2D push reads a pose.
 */
export function applyRemoteTransforms(
  tree: LiveTree,
  solvedBones: () => NodePatches = () => NO_PATCHES,
  followers: NodePatches = NO_PATCHES
): RelayPoses {
  const { relays } = relayInventory(tree);
  if (relays.length === 0) return NO_POSES;
  const run = relayRun(tree, solvedBones, undefined, followers);
  run.flush(run.entered, harnessFlushes(tree.ctx.project.physicsClock));
  return run.finish();
}

export interface AttachmentListeners {
  drivers: readonly LiveLink[];
  riders: readonly LiveLink[];
  seats: Map<string, NodePatch>;
}

/** Hears which moved target queued a listener, and which target a relay then wrote, by live path. */
export interface FlushListener {
  queued(listener: string, movedTarget: string): void;
  wrote(relay: string, target: string): void;
}

/** A single SceneTree transform list shared by relays, visual notifications and optional bone drivers. */
export function relayRun(
  tree: LiveTree,
  solvedBones: () => NodePatches,
  attachments?: AttachmentListeners,
  followers: NodePatches = NO_PATCHES
) {
  const { relays } = relayInventory(tree);
  const placed = attachments?.seats ?? new Map<string, NodePatch>();
  const locals = followers.size ? layeredPatches(followers, placed) : placed;
  const posed = layeredPatches({ get: (path) => solvedBones().get(path) }, locals);
  const listenerAt = new Map<string, ListEntry>();
  for (const relay of relays) if (relay.flags.useGlobal) listenerAt.set(relay.link.path, relay);
  for (const link of attachments?.drivers ?? []) listenerAt.set(link.path, { kind: 'driver', link });
  const queuedByTarget = new Map<string, ListEntry[]>();
  const moved = (target: LiveLink, reached: RelayClass['reached']) => {
    let queued = queuedByTarget.get(target.path);
    if (!queued) {
      queued = entriesQueuedBy(target, reached, tree, listenerAt);
      queuedByTarget.set(target.path, queued);
    }
    return queued;
  };
  const queuedBy = (relay: Relay) => moved(relay.target, relay.reached);
  const entered = entriesOnTheListAtEnterTree(tree, relays, queuedBy, [
    ...(attachments?.drivers.map((link) => listenerAt.get(link.path)!) ?? []),
    ...(attachments?.riders.flatMap((link) => moved(link, 'Node3D')) ?? []),
  ]);
  const entries = new Map(entered.map((entry) => [entry.link.path, entry]));
  const localRelayAt = new Map(relays.filter((r) => !r.flags.useGlobal).map((r) => [r.link.path, r]));
  const visuals = entered.filter((entry): entry is Visual => entry.kind === 'visual');
  const notified = new Map<string, Transform3D>();
  const targetWrites = attachments && new Set<string>();
  /** `writes` takes each push, over the poses of `below`. A bone driver writes no patch. */
  function flushIn(
    writes: Map<string, NodePatch>,
    below: PatchLookup,
    seen: Map<string, Transform3D>,
    written?: Set<string>,
    heard?: FlushListener
  ) {
    const reads = layeredPatches(below, writes);
    const pushing = new Set<Relay>();
    const push = (relay: Relay, queue: QueueTransformChange<string>, history: PushHistory): void => {
      const { path } = relay.target;
      const before = writes.get(path);
      if (pushing.has(relay) || !moveTarget(relay, tree, writes, posed, reads)) return;
      history.record(path, before);
      if (flagsAnyPart(relay.flags)) {
        written?.add(path);
        heard?.wrote(relay.link.path, path);
      }
      pushing.add(relay);
      for (const queued of queuedBy(relay)) {
        queue(queued.link.path);
        heard?.queued(queued.link.path, path);
      }
      const localTarget = localRelayAt.get(path);
      if (localTarget) {
        heard?.queued(localTarget.link.path, path);
        push(localTarget, queue, history);
      }
      pushing.delete(relay);
    };
    return (paths: readonly string[], count: number, driver?: (path: string) => void) => {
      const history = new PushHistory(writes);
      // Most notifications of a cycle draw nothing, so each visual composes its pose once, after the last.
      const pushesBeforeLast = new Map<string, number>();
      const listed = replayTransformFlushes(paths, count, (path, queue) => {
        const entry = entries.get(path)!;
        if (entry.kind === 'relay') push(entry, queue, history);
        else if (entry.kind === 'driver') driver?.(path);
        else pushesBeforeLast.set(path, history.count);
      });
      const posesAfter = new Map<number, PassGlobals>();
      for (const [path, pushes] of pushesBeforeLast) {
        let poses = posesAfter.get(pushes);
        if (!poses) {
          poses = passGlobals(tree, layeredPatches(below, history.after(pushes)));
          posesAfter.set(pushes, poses);
        }
        seen.set(path, poses.globalAt(path));
      }
      return listed;
    };
  }
  return {
    entered: entered.map((entry) => entry.link.path),
    moved: (link: LiveLink) => moved(link, 'Node3D').map((entry) => entry.link.path),
    visualState: () => [...notified],
    flush: flushIn(placed, followers, notified, targetWrites),
    finish(): RelayPoses {
      return {
        placed: targetWrites ? new Map([...targetWrites].map((path) => [path, placed.get(path)!])) : placed,
        drawn: drawnTransformsOf(visuals, tree, locals, notified),
      };
    },
    route(initial: readonly string[]) {
      const reached = new Set(initial);
      const targets = new Set<string>();
      const sources = new Set<string>();
      const drivers: string[] = [];
      const addRelay = (relay: Relay) => {
        if (sources.has(relay.link.path)) return;
        sources.add(relay.link.path);
        targets.add(relay.target.path);
        for (const queued of queuedBy(relay)) reached.add(queued.link.path);
        const local = localRelayAt.get(relay.target.path);
        if (local) addRelay(local);
      };
      const visible = new Set<string>();
      for (const path of reached) {
        const entry = entries.get(path)!;
        if (entry.kind === 'relay') addRelay(entry);
        else if (entry.kind === 'driver') drivers.push(path);
        else {
          visible.add(path);
          for (const child of childrenAMoveCarries(liveRelayView(tree), entry.link, 'Node3D'))
            visible.add(child.path);
        }
      }
      return { drivers, targets: [...targets], observers: [...visible], sources: [...sources] };
    },
    playback(
      active: Map<string, NodePatch>,
      seen: Map<string, Transform3D>,
      written: Set<string>,
      targets: ReadonlySet<string>,
      observers: ReadonlySet<string>,
      heard?: FlushListener
    ) {
      const reads = layeredPatches(locals, active);
      const observed = visuals.filter((entry) => observers.has(entry.link.path));
      const fileDrawn = drawnTransformsOf(observed, tree, locals, notified);
      const transformAt = (path: string) =>
        (reads.get(path)?.transform as Transform3D | undefined) ??
        (tree.at(path)!.step.node.properties as { transform?: Transform3D }).transform ??
        identityTransform3D();
      for (const entry of observed) {
        const path = entry.link.path;
        const file = notified.get(path);
        if (file && !seen.has(path)) seen.set(path, file);
      }
      return {
        flush: flushIn(active, locals, seen, written, heard),
        sampleTargets(read: MixerLocal, pending: Set<string>) {
          for (const path of targets) {
            const transform = read(path, transformAt(path));
            if (!transform) continue;
            active.set(path, { transform });
            for (const { link } of moved(tree.at(path)!, 'Node3D')) pending.add(link.path);
          }
        },
        locals() {
          const drawn = drawnTransformsOf(observed, tree, reads, seen);
          const locals = new Map<string, RelayLocal>();
          for (const path of targets) {
            if (!written.has(path)) continue;
            const local = drawn.get(path)?.transform as Transform3D | undefined;
            locals.set(path, { transform: local ?? transformAt(path), correction: false });
          }
          for (const path of observers) {
            if (locals.has(path) || (!drawn.has(path) && !fileDrawn.has(path))) continue;
            const logical = transformAt(path);
            const base = active.has(path)
              ? logical
              : ((fileDrawn.get(path)?.transform as Transform3D | undefined) ?? logical);
            const local = (drawn.get(path)?.transform as Transform3D | undefined) ?? logical;
            if (!sameTransform3D(local, base))
              locals.set(path, {
                transform: multiplyTransform3D(local, affineInverseTransform3D(base)),
                correction: true,
              });
          }
          return locals;
        },
      };
    },
  };
}

/** The flushes by the harness frame, once for each clock: a clock is one object per value pair. */
const harnessFlushes = perObject((clock: PhysicsClock) => transformFlushesThrough(HARNESS_CAPTURE, clock));

/** A RemoteTransform3D or RemoteTransform2D whose target Godot caches on enter-tree. */
interface Relay extends Push {
  readonly kind: 'relay';
  readonly reached: RelayClass['reached'];
}

/**
 * A VisualInstance3D a relay can move. Godot hands its global transform to the server only when a
 * flush notifies it (`visual_instance_3d.cpp:90-96`), so it draws where that left it.
 */
interface Visual {
  readonly kind: 'visual';
  readonly link: LiveLink;
}

/** What the replay keeps on the transform-change list: a relay, or a visual it can move. */
type ListEntry = Relay | Visual | { kind: 'driver'; link: LiveLink };

/** The live tree as the relay walk reads it. A `%Name` resolves through the tree's unique names. */
export const liveRelayView = perObject((tree: LiveTree): RelayTreeView<LiveLink> => ({
  typeOf: (link) => link.step.node.type,
  rawPropertiesOf: (link) => link.step.node.rawProperties,
  childrenOf: (link) => tree.fold<void, LiveLink>(undefined, (child) => child, link),
  isAtOrAbove: (upper, link) => relativeTo(upper.path, link.path) !== undefined,
  nodeAt: (from, literal) => {
    const path = resolveLiteralOnLiveTree(from.path, literal, tree);
    return path === null ? null : tree.at(path);
  },
}));

/** The relays, direct path followers and bone attachments that can place nodes on entry. */
export const relayInventory = perObject((tree: LiveTree) => {
  let hasDriver = false;
  let hasAttachment = false;
  const view = liveRelayView(tree);
  const relays: Relay[] = [];
  // Include relays without a valid target. A live remote_path write can give them one.
  const spatialSources: LiveLink[] = [];
  let followers: Map<LiveLink, LiveLink[]> | undefined;
  let followers2D: Map<LiveLink, LiveLink[]> | undefined;
  tree.fold<LiveLink | undefined, void>(undefined, (link, parent, descend) => {
    if (parent && isFollowerOf(link, parent, 'PathFollow3D', 'Path3D')) {
      followers = withFollower(followers, parent, link);
    }
    if (parent && isFollowerOf(link, parent, 'PathFollow2D', 'Path2D')) {
      followers2D = withFollower(followers2D, parent, link);
    }
    const type = view.typeOf(link);
    if (type === 'BoneAttachment3D') {
      hasAttachment = true;
      hasDriver ||= (link.step.node.properties as BoneAttachment3DProperties).overridePose;
    }
    if (type === 'RemoteTransform3D') spatialSources.push(link);
    const relay = relayOf(view, link);
    if (relay) {
      const { target, relayClass, flags } = relay;
      relays.push({
        kind: 'relay',
        link,
        target,
        space: relayClass.space,
        reached: relayClass.reached,
        flags,
      });
    }
    descend(link);
  });
  return { relays, spatialSources, hasDriver, hasAttachment, followers, followers2D };
});

/** A follower binds to a direct parent of its path type only (path_2d.cpp:347, path_3d.cpp:385). */
function isFollowerOf(link: LiveLink, parent: LiveLink, follower: string, path: string): boolean {
  return link.step.node.type === follower && parent.step.node.type === path;
}

function withFollower(
  followers: Map<LiveLink, LiveLink[]> | undefined,
  parent: LiveLink,
  link: LiveLink
): Map<LiveLink, LiveLink[]> {
  const byParent = followers ?? new Map<LiveLink, LiveLink[]>();
  const children = byParent.get(parent);
  if (children) children.push(link);
  else byParent.set(parent, [link]);
  return byParent;
}

/**
 * The entries that entering the tree puts on the transform-change list, in tree order: every
 * visual a relay can move, a RemoteTransform3D in global coordinates, which alone asks for the
 * notification (`remote_transform_3d.cpp:101-102`, `node_3d.cpp:94`), and every RemoteTransform2D,
 * as every CanvasItem goes on the list (`canvas_item.cpp:365-367`).
 */
function entriesOnTheListAtEnterTree(
  tree: LiveTree,
  relays: readonly Relay[],
  queuedBy: (relay: Relay) => readonly ListEntry[],
  extra: readonly ListEntry[]
): ListEntry[] {
  const entryAt = new Map(extra.map((entry) => [entry.link.path, entry]));
  for (const relay of relays) {
    if (relay.space === 'Node2D' || relay.flags.useGlobal) entryAt.set(relay.link.path, relay);
    for (const entry of queuedBy(relay)) entryAt.set(entry.link.path, entry);
  }
  const entered: ListEntry[] = [];
  tree.fold<void, void>(undefined, (link, _, descend) => {
    const entry = entryAt.get(link.path);
    if (entry) entered.push(entry);
    descend();
  });
  return entered;
}

/**
 * The entries a move of `target` queues, in the order Godot queues them ({@link nodesAMoveReaches}).
 * Each listener comes from `listenerAt`, and each visual it meets joins it.
 */
function entriesQueuedBy(
  target: LiveLink,
  reached: RelayClass['reached'],
  tree: LiveTree,
  listenerAt: Map<string, ListEntry>
): ListEntry[] {
  return nodesAMoveReaches(liveRelayView(tree), target, reached).flatMap(
    (link) => listenerOrVisualAt(link, listenerAt) ?? []
  );
}

/** The listener at `link`, or the visual it is, added to `listenerAt` on the first ask. */
function listenerOrVisualAt(link: LiveLink, listenerAt: Map<string, ListEntry>): ListEntry | undefined {
  const listener = listenerAt.get(link.path);
  if (listener || !descendsFromClass(link.step.node.type, 'VisualInstance3D')) return listener;
  const visual: Visual = { kind: 'visual', link };
  listenerAt.set(link.path, visual);
  return visual;
}

/**
 * The local transforms render needs so each of `visuals` stands where its last notification drew
 * it, and each Node3D child of a visual drawn off its node pose that is no visual stands at its own
 * pose: a visual carries its children in render, but in Godot only the visual's own instance lags.
 */
function drawnTransformsOf(
  visuals: readonly Visual[],
  tree: LiveTree,
  placed: PatchLookup,
  notified: ReadonlyMap<string, Transform3D>
): NodePatches {
  const view = liveRelayView(tree);
  const drawn = new Map<string, NodePatch>();
  const visualPaths = new Set(visuals.map(({ link }) => link.path));
  const { globalAt: nodePoseAt } = passGlobals(tree, placed);
  const drawnGlobals = passGlobals(tree, layeredPatches(placed, drawn));
  const standAt = ({ path, step }: LiveLink, global: Transform3D): void => {
    if (sameTransform3D(global, drawnGlobals.globalAt(path))) return;
    const parentPath = isTopLevelItem(step.node) ? null : parentPathOf(path);
    const parentGlobal = parentPath === null ? identityTransform3D() : drawnGlobals.globalAt(parentPath);
    drawn.set(path, { transform: relativeTransform3D(global, parentGlobal) });
    drawnGlobals.forget(path);
  };
  // Each pose is read after the nodes above it have moved, as a moved parent carries its children.
  for (const visual of visuals) {
    const ownPose = nodePoseAt(visual.link.path);
    const drawnPose = notified.get(visual.link.path) ?? ownPose;
    if (!drawn.size && sameTransform3D(drawnPose, ownPose)) continue;
    standAt(visual.link, drawnPose);
    // A lagging parent can carry a lagging visual to its drawn pose already, so its children
    // need their own pose even when the visual itself takes no drawn transform.
    if (sameTransform3D(drawnPose, ownPose)) continue;
    for (const child of childrenAMoveCarries(view, visual.link, 'Node3D')) {
      if (!visualPaths.has(child.path)) standAt(child, nodePoseAt(child.path));
    }
  }
  return drawn;
}
