import * as THREE from 'three';

/**
 * The camera the paraboloid renders through: the light's pose, and a projection that maps the
 * distance the vertex stage writes into z, from the light to `far`, onto the clip range. Godot
 * writes `distance / z_far * 2 - 1` and renders through an identity projection
 * (`scene_forward_clustered.glsl:503-518`, `renderer_scene_cull.cpp:2661`).
 */
export class ParaboloidCamera extends THREE.Camera {
  far = 1;

  updateProjectionMatrix(): void {
    this.projectionMatrix.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2 / this.far, -1, 0, 0, 0, 1);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}
