import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';

type NodeLookup = Pick<Scene, 'getNodeOrNull'>;

/** Null before the host has sent a scene. */
export function sceneRootOf(scene: NodeLookup): NodeHandle | null {
  return scene.getNodeOrNull('.');
}

/** `get_node` from the root window, the scene root's parent, as a live path is relative to it. */
export function nodeAtLivePath(scene: NodeLookup, livePath: string): NodeHandle | null {
  return sceneRootOf(scene)?.getParent()?.getNodeOrNull(livePath) ?? null;
}

/** The absolute path a live path names, whether or not a node is there yet. Null before a scene. */
export function absolutePathAt(scene: NodeLookup, livePath: string): string | null {
  const rootWindow = sceneRootOf(scene)?.getParent();
  return rootWindow ? `${rootWindow.path}/${livePath}` : null;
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
export function livePathOf(node: NodeHandle | null): string | null {
  return node?.isInsideTree() ? namesBelowRootWindow(node).join('/') : null;
}
