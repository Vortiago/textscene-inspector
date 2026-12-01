import type { TscnNode } from '../../parser/types.js';
import type { LiveNode } from '../../resources/liveNode.js';
import { liveTreeOf, type LiveTreeContext } from '../liveSceneTree.js';

/** A node in the live tree: its effective (collapsed) identity and its full path. */
export interface LiveTreeEntry {
  node: LiveNode;
  path: string;
}

/** `descend` false skips the children. Skips a scene tile's instance, as Godot's Scene dock lists none. */
export function collectLiveNodes(
  roots: readonly TscnNode[],
  ctx: LiveTreeContext,
  predicate: (node: LiveNode) => boolean,
  descend?: (node: LiveNode) => boolean
): LiveTreeEntry[] {
  const found: LiveTreeEntry[] = [];
  liveTreeOf(roots, ctx).fold<void, void>(undefined, ({ raw, step, path }, _, descendInto) => {
    if (raw.isUnowned) return;
    if (predicate(step.node)) found.push({ node: step.node, path });
    if (!descend || descend(step.node)) descendInto();
  });
  return found;
}
