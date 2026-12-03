import type { ShaderText } from '../../../../resources/materials/shadermaterial/types';
import { particleProcessMaterialShader } from '../../../../shaders/particles/particleProcessMaterialShader';
import type { ProcessMaterialSource } from './processMaterial';

/** The text the server steps: a ParticleProcessMaterial's is the one Godot writes for it. */
export function processShaderText(process: ProcessMaterialSource): ShaderText {
  if ('shader' in process) return process.shader;
  const { source, textures, file } = process.builtIn;
  const { code, parameters } = particleProcessMaterialShader(source);
  return { code, file, parameters, textures };
}
