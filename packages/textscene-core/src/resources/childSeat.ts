import type { TscnNode } from '../parser/types.js';
import type { LiveNode } from './liveNode.js';
import { nodePathNames } from '../godot/string/nodePath.js';

/** The names that reach `child` from the node that holds it: its `instanceSubPath`, then its own. */
export function seatOf(child: TscnNode): string[] {
  return child.instanceSubPath ? [...nodePathNames(child.instanceSubPath), child.name] : [child.name];
}

/**
 * An override adds no node, and a deep child mounts below another node.
 *
 * @canonical Whether a child an instance node holds is a node right below it
 */
export function isDirectChild(child: TscnNode): boolean {
  // packed_scene.cpp:280-283
  return !child.instanceSubPath && !child.overridesExistingNode;
}

/** How many names of `path` reach `child`, or 0 where the path leads elsewhere. */
function reachOf(child: TscnNode, path: readonly string[]): number {
  if (!child.instanceSubPath) return child.name === path[0] ? 1 : 0;
  // Before the split: each graft asks this of every sibling, on each live write.
  if (!path.includes(child.name)) return 0;
  const seat = seatOf(child);
  return seat.every((name, i) => path[i] === name) ? seat.length : 0;
}

/**
 * The child that the most names of `path` reach, with how many do, or null where none is reached.
 *
 * @canonical The child of an instance node that a path below it reaches
 */
export function deepestSeated(
  children: readonly TscnNode[],
  path: readonly string[],
  isCandidate: (child: TscnNode) => boolean = () => true
): { index: number; length: number } | null {
  let best: { index: number; length: number } | null = null;
  for (const [index, child] of children.entries()) {
    const length = reachOf(child, path);
    if (length > (best?.length ?? 0) && isCandidate(child)) best = { index, length };
  }
  return best;
}

/** A node on a path below an instance node, with the child index and the count of names that reach it. */
export interface SeatedNode {
  readonly node: LiveNode;
  readonly index: number;
  readonly length: number;
}

// An override left at a deeper seat found no node there, so nothing stands at its path.
const standsAtSeat = (child: TscnNode) => !child.instanceSubPath || !child.overridesExistingNode;

/** The nodes of `tree` that `path` passes through, as far as it finds one. */
export function nodesAlong(tree: readonly LiveNode[], path: readonly string[]): readonly SeatedNode[] {
  const first = deepestSeated(tree, path, standsAtSeat);
  if (!first) return [];
  const along: SeatedNode[] = [{ ...first, node: tree[first.index]! }];
  for (let depth = first.length; depth < path.length; depth++) {
    const siblings = along.at(-1)!.node.children;
    const index = siblings.findIndex(({ name }) => name === path[depth]);
    if (index === -1) break;
    along.push({ node: siblings[index]!, index, length: depth + 1 });
  }
  return along;
}

/** Whether `path` below a GLB root may name an object of the GLB, which no heading states. */
export function mayNameGlbObject(tree: readonly LiveNode[], path: readonly string[]): boolean {
  return !deepestSeated(tree, path, (child) => !child.overridesExistingNode);
}
