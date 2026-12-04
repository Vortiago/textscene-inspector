import type { Transform2DColumns } from '../../../../godot/math/transform2d';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { MultiMeshInstance } from '../../../../resources/meshes/multimesh';
import {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_CUSTOM_OFFSET,
  PARTICLE_FLOATS,
} from '../../../shared/particles3d/particleBuffer';

/** The two transform rows of a 2D instance. */
const ROWS_2D_FLOATS = 8;
const VECTOR_FLOATS = 4;

/** Each copied row as the 2D copy writes it (`particles_copy.glsl:216-222`). */
export function canvasParticles(copies: Float32Array): MultiMeshInstance[] {
  return Array.from({ length: copies.length / PARTICLE_FLOATS }, (_, index) => {
    const at = index * PARTICLE_FLOATS;
    return {
      transform: copies.subarray(at, at + ROWS_2D_FLOATS),
      color: copies.subarray(at + PARTICLE_COLOR_OFFSET, at + PARTICLE_COLOR_OFFSET + VECTOR_FLOATS),
      customData: copies.subarray(at + PARTICLE_CUSTOM_OFFSET, at + PARTICLE_CUSTOM_OFFSET + VECTOR_FLOATS),
    };
  });
}

/** `_update_particle_emission_transform` (`gpu_particles_2d.cpp:136-144`). */
export function emissionTransform3D({ a, b, c, d, tx, ty }: Transform2DColumns): Transform3D {
  return {
    basis_x: { x: a, y: c, z: 0 },
    basis_y: { x: b, y: d, z: 0 },
    basis_z: { x: 0, y: 0, z: 1 },
    origin: { x: tx, y: ty, z: 0 },
  };
}
