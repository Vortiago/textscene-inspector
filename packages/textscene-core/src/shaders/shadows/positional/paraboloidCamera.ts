import * as THREE from 'three';

/** Maps the light distance to clip, as Godot's bent z (`scene_forward_clustered.glsl:503-518`). */
export class ParaboloidCamera extends THREE.Camera {
  far = 1;

  updateProjectionMatrix(): void {
    this.projectionMatrix.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2 / this.far, -1, 0, 0, 0, 1);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}
