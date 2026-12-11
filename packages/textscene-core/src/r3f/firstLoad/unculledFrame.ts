import type * as THREE from 'three';

/**
 * So the frame compiles each program a camera move would. Answers the call that restores the culling.
 * @notPerFrame once, in a view's first drawn frame
 */
export function uncullEveryObject(scene: THREE.Object3D): () => void {
  const culled: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (!object.frustumCulled) return;
    object.frustumCulled = false;
    culled.push(object);
  });
  return () => {
    for (const object of culled) object.frustumCulled = true;
  };
}
