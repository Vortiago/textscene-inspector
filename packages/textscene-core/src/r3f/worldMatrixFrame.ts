import type * as THREE from 'three';

/** Written only by `withWorldFrame`: the roots refreshed in the frame that runs, or null outside one. */
let refreshedRoots: Set<THREE.Object3D> | null = null;

/** Runs `draw` with the world matrices of `scene` refreshed once, as Godot's cull sets each once. */
export function withWorldFrame<T>(scene: THREE.Object3D, draw: () => T): T {
  const outer = refreshedRoots;
  scene.updateMatrixWorld();
  refreshedRoots = new Set([scene]);
  try {
    return draw();
  } finally {
    refreshedRoots = outer;
  }
}

/** Makes the world matrices of `object` and its subtree current: in a frame, one pass a root. */
export function refreshWorld(object: THREE.Object3D): void {
  if (!refreshedRoots) return object.updateWorldMatrix(true, true);
  const root = rootOf(object);
  if (refreshedRoots.has(root)) return;
  root.updateMatrixWorld();
  refreshedRoots.add(root);
}

function rootOf(object: THREE.Object3D): THREE.Object3D {
  let root = object;
  while (root.parent) root = root.parent;
  return root;
}
