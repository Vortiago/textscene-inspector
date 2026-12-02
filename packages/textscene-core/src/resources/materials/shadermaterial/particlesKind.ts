import { ShaderMode, shaderModeOf } from '../../../godot/rendering/shaderLanguage';
import type { ResourceKind } from '../../reading';
import { decodeShaderText } from './decode';
import type { ShaderText } from './types';

/** The process material of a GPUParticles3D as a ShaderMaterial: its text. Any other shader steps no particle. */
export const PARTICLES_SHADER_MATERIAL: ResourceKind<ShaderText> = {
  name: 'ShaderMaterial',
  accepts: (type) => type === 'ShaderMaterial',
  decode: ({ properties }, follow) => {
    const shader = decodeShaderText(properties, follow);
    return shader && shaderModeOf(shader.code) === ShaderMode.PARTICLES ? shader : null;
  },
};
