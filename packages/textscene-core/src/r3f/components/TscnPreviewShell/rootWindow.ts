import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';

/** The root window, the parent of the scene's root node. Null before the host has sent a scene. */
function rootWindowOf(scene: Pick<Scene, 'getNodeOrNull'>): NodeHandle | null {
  return scene.getNodeOrNull('.')?.getParent() ?? null;
}

/** `get_node` from the root window, as a live path names a node relative to it. Null for no node. */
export function nodeAtLivePath(scene: Pick<Scene, 'getNodeOrNull'>, livePath: string): NodeHandle | null {
  return rootWindowOf(scene)?.getNodeOrNull(livePath) ?? null;
}

/**
 * The live path of each ancestor below the root window and of the node, root first: what
 * `get_path_to` from the root window gives, built from `get_parent` and each name.
 */
export function livePathsOf(node: NodeHandle): string[] {
  const names: string[] = [];
  for (let at: NodeHandle | null = node; at?.getParent(); at = at.getParent()) names.unshift(at.name);
  return names.map((_, index) => names.slice(0, index + 1).join('/'));
}

/** Null for a node a new text has freed, whose parent no longer answers. */
export function livePathOf(node: NodeHandle | null): string | null {
  return node?.isInsideTree() ? (livePathsOf(node).at(-1) ?? null) : null;
}
