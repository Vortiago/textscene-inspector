import { DEFAULT_MATERIAL_SHADER } from '../../godot/rendering/materials/defaultMaterial.js';
import {
  COMPATIBILITY_OVERDRAW_SHADER,
  OVERDRAW_SHADER,
  SHADOW_SPLITS_SHADER,
} from '../../godot/rendering/materials/debugDrawMaterials.js';
import type { DebugReplacement } from '../../shaders/pipeline/debugSurfaces.js';
import { rendererOf, type RenderingMethod } from '../../shaders/preprocessor/renderingMethod.js';
import { surfaceShaderOf, type SurfaceShader } from '../spatialShader/surfaceShader.js';

function replacementShader(code: string, mode: string): SurfaceShader {
  const surface = surfaceShaderOf({
    defaultMaterial: { code, file: `the ${mode} debug material`, parameters: {}, textures: {} },
  });
  return { ...surface, generatedFor: `${mode} debug mode` };
}

const RENDERING_DEVICE: Readonly<Record<DebugReplacement, SurfaceShader>> = {
  lighting: replacementShader(DEFAULT_MATERIAL_SHADER, 'Lighting'),
  overdraw: replacementShader(OVERDRAW_SHADER, 'Overdraw'),
  'shadow-splits': replacementShader(SHADOW_SPLITS_SHADER, 'Directional Shadow Splits'),
};

const COMPATIBILITY = {
  ...RENDERING_DEVICE,
  overdraw: replacementShader(COMPATIBILITY_OVERDRAW_SHADER, 'Overdraw'),
};

/** The shader that `replacement` draws surfaces with under the project's renderer. */
export function replacementShaderOf(
  replacement: DebugReplacement,
  renderingMethod: RenderingMethod = 'forward_plus'
): SurfaceShader {
  return (rendererOf(renderingMethod) === 'gl_compatibility' ? COMPATIBILITY : RENDERING_DEVICE)[replacement];
}
