import * as THREE from 'three';
import { readLightPose } from './lightPose.js';

/** Written only by `OmniCubeCamera.lookAt`, and valid only inside that call. */
const scratchPosition = new THREE.Vector3();
const scratchRotation = new THREE.Quaternion();
const scratchTarget = new THREE.Vector3();

/** Godot turns each face with the light (`renderer_scene_cull.cpp:2468`), three along the world's axes. */
export class OmniCubeCamera extends THREE.PerspectiveCamera {
  /** The light whose rotation turns each face. Null keeps the world's axes. */
  light: THREE.Object3D | null = null;

  /**
   * Turns the face three aims and its `up` by the light's rotation.
   * @perFrame
   */
  override lookAt(target: THREE.Vector3 | number, y?: number, z?: number): void {
    // A type test, not `instanceof`: three's renderer can hold another copy of the class.
    if (typeof target === 'number') scratchTarget.set(target, y ?? 0, z ?? 0);
    else scratchTarget.copy(target);
    if (this.light) {
      readLightPose(this.light, scratchPosition, scratchRotation);
      scratchTarget.sub(this.position).applyQuaternion(scratchRotation).add(this.position);
      this.up.applyQuaternion(scratchRotation);
    }
    super.lookAt(scratchTarget);
  }
}
