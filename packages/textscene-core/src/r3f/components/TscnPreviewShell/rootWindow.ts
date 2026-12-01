import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';
import { ROOT_WINDOW_PATH } from '../../../scene/nodePathWalk.js';

type NodeLookup = Pick<Scene, 'getNodeOrNull'>;

/** Null before the host has sent a scene. */
export function sceneRootOf(scene: NodeLookup): NodeHandle | null {
  return scene.getNodeOrNull('.');
}

/** `get_node` from the root window, the scene root's parent, as a live path is relative to it. */
export function nodeAtLivePath(scene: NodeLookup, livePath: string): NodeHandle | null {
  return sceneRootOf(scene)?.getParent()?.getNodeOrNull(livePath) ?? null;
}

/** The absolute path a live path names, whether or not a node or a scene root is there yet. */
export function absolutePathAt(livePath: string): string {
  return `${ROOT_WINDOW_PATH}/${livePath}`;
}

/** The name of the node and of each ancestor below the root window, root first, by `get_parent`. */
function namesBelowRootWindow(node: NodeHandle): string[] {
  const names: string[] = [];
  for (let at = node, parent = at.getParent(); parent; at = parent, parent = at.getParent()) {
    names.unshift(at.name);
  }
  return names;
}

/** `get_path_to` from the root window for each ancestor and the node, root first. */
export function livePathsOf(node: NodeHandle): string[] {
  const names = namesBelowRootWindow(node);
  return names.map((_, index) => names.slice(0, index + 1).join('/'));
}

/** Null for a node a new text has freed, whose parent no longer answers. */
export function livePathOfNode(node: NodeHandle | null): string | null {
  return node?.isInsideTree() ? namesBelowRootWindow(node).join('/') : null;
}
