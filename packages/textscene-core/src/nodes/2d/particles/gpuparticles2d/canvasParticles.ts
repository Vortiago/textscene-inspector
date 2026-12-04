import type { MultiMeshInstance } from '../../../../resources/meshes/multimesh';
import { TRANSFORM_2D_FLOATS, VECTOR_FLOATS } from '../../../../shaders/canvas/canvasMultiMesh';
import {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_CUSTOM_OFFSET,
  PARTICLE_FLOATS,
} from '../../../shared/particles3d/particleBuffer';

/** Each copied row as the 2D copy writes it (`particles_copy.glsl:216-222`). */
export function canvasParticles(copies: Float32Array): MultiMeshInstance[] {
  return Array.from({ length: copies.length / PARTICLE_FLOATS }, (_, index) => {
    const at = index * PARTICLE_FLOATS;
    return {
      transform: copies.subarray(at, at + TRANSFORM_2D_FLOATS),
      color: copies.subarray(at + PARTICLE_COLOR_OFFSET, at + PARTICLE_COLOR_OFFSET + VECTOR_FLOATS),
      customData: copies.subarray(at + PARTICLE_CUSTOM_OFFSET, at + PARTICLE_CUSTOM_OFFSET + VECTOR_FLOATS),
    };
  });
}
