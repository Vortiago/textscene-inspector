import type { MultiMeshInstance } from '../../../resources/meshes/multimesh';
import type { RenderedParticle } from './simulate';

/** Each particle as the instance `_update_internal` writes (`cpu_particles_2d.cpp:1212-1220`). */
export function poseInstances(pose: readonly RenderedParticle[]): MultiMeshInstance[] {
  return pose.map(({ transform: { a, b, c, d, tx, ty }, color, custom, active }) => ({
    transform: active ? new Float32Array([a, c, 0, tx, b, d, 0, ty]) : new Float32Array(8),
    color: new Float32Array([color.r, color.g, color.b, color.a]),
    customData: new Float32Array(custom),
  }));
}
