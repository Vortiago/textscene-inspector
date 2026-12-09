import * as THREE from 'three';
import { drawableLocalBox, type Drawable } from '../drawable.js';

/** Written only by `CasterVolume.intersectsObject`, and valid only inside that call. */
const casterBox = new THREE.Box3();

/**
 * The planes that hold a shadow pass's casters: a caster's world box meets them, as Godot culls an
 * instance's AABB against the planes (`dynamic_bvh.h:137-177`). three's own test takes the bounding
 * sphere, which reaches past a corner.
 */
export class CasterVolume extends THREE.Frustum {
  override intersectsObject(object: THREE.Object3D): boolean {
    casterBox.copy(drawableLocalBox(object as Drawable)).applyMatrix4(object.matrixWorld);
    return this.intersectsBox(casterBox);
  }
}
