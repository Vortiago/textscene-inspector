import { perObject } from '@textscene/utils/perObject';
import type { LiveLink, LiveTree } from '../../../r3f/liveSceneTree.js';
import { parentPathOf } from '../../../utils/nodePath.js';
import { parentMoveCarries, relayOf, type RelayTreeView } from './relayTree.js';
import { liveRelayView, relayInventory } from './remoteTransforms.js';

type Writes = ReadonlyMap<string, Readonly<Record<string, string>>>;
const NO_TARGETS: readonly string[] = [];

/** Index the possible listeners once. The live flags and targets are read on every write. */
const sourcesBelow = perObject((tree: LiveTree) => {
  const sources = new Map<string, LiveLink[]>();
  for (const source of relayInventory(tree).spatialSources) {
    for (let path: string | null = source.path; path !== null; path = parentPathOf(path)) {
      const at = sources.get(path);
      if (at) at.push(source);
      else sources.set(path, [source]);
    }
  }
  return sources;
});

/** Which targets a write can move before the next draw, including both ends of a retarget. */
export function remoteTargetsOf(
  tree: LiveTree,
  edited: LiveLink,
  writes: Writes,
  newPath?: string
): readonly string[] {
  const sources = sourcesBelow(tree);
  if (!sources.has(edited.path)) return NO_TARGETS;
  const base = liveRelayView(tree);
  const view: RelayTreeView<LiveLink> = writes.size
    ? {
        ...base,
        rawPropertiesOf(node) {
          const patch = writes.get(node.path);
          const raw = base.rawPropertiesOf(node);
          return patch ? { ...raw, ...patch } : raw;
        },
      }
    : base;
  const moved = new Set<string>([edited.path]);
  if (newPath !== undefined) {
    const props = { ...view.rawPropertiesOf(edited), remote_path: newPath };
    const next = relayOf({ ...view, rawPropertiesOf: () => props }, edited);
    if (next) moved.add(next.target.path);
  }

  // Each path enters the queue once, even where a user connects the relays in a cycle.
  for (const path of moved) {
    const listeners = sources.get(path);
    if (!listeners) continue;
    for (const source of listeners) {
      const relay = relayOf(view, source);
      if (!relay || moved.has(relay.target.path)) continue;
      if (source.path !== path && (!relay.flags.useGlobal || !carriedTo(tree, view, path, source))) continue;
      moved.add(relay.target.path);
    }
  }
  moved.delete(edited.path);
  return [...moved];
}

/** Node3D propagates transforms through inheriting children (node_3d.cpp:106-133). */
function carriedTo(tree: LiveTree, view: RelayTreeView<LiveLink>, path: string, source: LiveLink): boolean {
  let child = source;
  while (child.path !== path) {
    if (!parentMoveCarries(view, child, 'Node3D')) return false;
    const parent = parentPathOf(child.path);
    const link = parent === null ? null : tree.at(parent);
    if (!link) return false;
    child = link;
  }
  return true;
}
