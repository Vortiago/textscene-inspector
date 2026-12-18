import type * as THREE from 'three';

/**
 * A world transform that turns the winding over mirrors (render_forward_clustered.cpp:411).
 * @perFrame
 */
export function isMirrored(object: THREE.Object3D): boolean {
  return object.matrixWorld.determinantAffine() < 0;
}
