import * as THREE from 'three';
import { drawableLocalBox, type Drawable } from '../../pipeline/drawable.js';

/** Written only by `CasterVolume.intersectsObject`, and valid only inside that call. */
const casterBox = new THREE.Box3();

/** Caster planes tested on the world box, not three's sphere, as Godot does (`dynamic_bvh.h:137-177`). */
export class CasterVolume extends THREE.Frustum {
  override intersectsObject(object: THREE.Object3D): boolean {
    casterBox.copy(drawableLocalBox(object as Drawable)).applyMatrix4(object.matrixWorld);
    return this.intersectsBox(casterBox);
  }
}
