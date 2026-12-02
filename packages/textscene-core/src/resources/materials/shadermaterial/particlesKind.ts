import { ShaderMode, shaderModeOf } from '../../../godot/rendering/shaderLanguage';
import type { ResourceKind } from '../../reading';
import { decodeShaderText } from './decode';
import type { ShaderText } from './types';

/** Any shader other than a particles shader steps no particle. */
export const PARTICLES_SHADER_MATERIAL: ResourceKind<ShaderText> = {
  name: 'ShaderMaterial',
  accepts: (type) => type === 'ShaderMaterial',
  decode: ({ properties }, follow) => {
    const shader = decodeShaderText(properties, follow);
    return shader && shaderModeOf(shader.code) === ShaderMode.PARTICLES ? shader : null;
  },
};
