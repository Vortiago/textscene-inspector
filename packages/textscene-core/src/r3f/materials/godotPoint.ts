/**
 * Godot's POINT_SIZE and POINT_COORD in three's programs: `use_point_size` sets each point's
 * square to `point_size` pixels (`material.cpp:1229-1232`, else 1 px, `scene_forward_clustered.glsl:446`)
 * and reads the albedo map at the point coordinate, not the UV (`material.cpp:1612-1615`).
 */

import { type ProgramInjection } from '../materialProgramInputs';
import { editedProgram } from '../programEdit/chunkPatch';
import { recordedUniform } from './recordedOnMaterial';
import { BASE_MATERIAL_3D_DEFAULTS } from '../../godot/scene/baseMaterial3D';

const POINT_SIZE_KEY = 'godotPointSize';
const PROJECT_CHUNK = '#include <project_vertex>';

/** Writes `gl_PointSize` as the recorded size, 1 px by default, in framebuffer px (`material.cpp:1232`). */
const GODOT_POINT_SIZE: ProgramInjection = {
  cacheKey: 'godot-point-size',
  onBeforeCompile(shader) {
    shader.uniforms[POINT_SIZE_KEY] = recordedUniform(
      this,
      POINT_SIZE_KEY,
      BASE_MATERIAL_3D_DEFAULTS.pointSize
    );
    const size = `${PROJECT_CHUNK}\n\tgl_PointSize = ${POINT_SIZE_KEY};`;
    editedProgram(shader, { vertex: [{ three: PROJECT_CHUNK, godot: size }] }, 'point size');
    shader.vertexShader = `uniform float ${POINT_SIZE_KEY};\n${shader.vertexShader}`;
  },
};

/**
 * A 2D canvas point, one viewport pixel (`canvas.glsl:268`): the 2D view's viewport pixel is a CSS pixel.
 *
 * @canonical The size of a point on the 2D canvas
 */
export function canvasPointSize(pixelRatio: number): {
  injection: ProgramInjection;
  userData: Record<string, number>;
} {
  return { injection: GODOT_POINT_SIZE, userData: { [POINT_SIZE_KEY]: pixelRatio } };
}
