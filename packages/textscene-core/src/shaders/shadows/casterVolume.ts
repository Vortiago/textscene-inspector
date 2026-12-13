import * as THREE from 'three';
import { drawableLocalBox, type Drawable } from '../pipeline/drawable.js';
import { transformBox } from '../pipeline/transformBox.js';

/** The owning node knows the bounds of the whole instance, including a custom box and its margin. */
export interface CasterBounds {
  worldBox?(target: THREE.Box3): void;
}

const BOUNDS = Symbol('casterBounds');
type CasterHook = THREE.Object3D['onBeforeShadow'] & { [BOUNDS]?: CasterBounds };

/** The hook follows a surface onto each mesh or draw pass that represents the same node. */
export function setCasterBounds(hook: CasterHook, source: CasterBounds): void {
  if (source.worldBox) hook[BOUNDS] = source;
}

/** Written only by `CasterVolume.intersectsObject`, and valid only inside that call. */
const casterBox = new THREE.Box3();

/** Caster planes tested on the instance's world box (`dynamic_bvh.h:137-177`). */
export class CasterVolume extends THREE.Frustum {
  override intersectsObject(object: THREE.Object3D): boolean {
    const instance = (object.onBeforeShadow as CasterHook)[BOUNDS];
    if (instance?.worldBox) {
      instance.worldBox(casterBox);
      if (!casterBox.isEmpty()) return this.intersectsBox(casterBox);
    }
    // A standalone three surface or a node still waiting for its placement uses the draw's bounds.
    transformBox(casterBox.copy(drawableLocalBox(object as Drawable)), object.matrixWorld);
    return this.intersectsBox(casterBox);
  }
}
