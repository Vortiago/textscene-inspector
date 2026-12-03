import { ShaderMode } from '../../../godot/rendering/shaderLanguage';
import type { ResourceKind } from '../../reading';
import { optionalReference } from '../../reading/read';
import { decodeShaderText } from '../shadermaterial/decode';
import { SHADER_MODE } from './shaderMode';
import { decodeFogMaterial } from './decode';
import type { FogVolumeMaterial } from './types';

export const FOG_VOLUME_MATERIAL: ResourceKind<FogVolumeMaterial> = {
  name: 'FogVolumeMaterial',
  accepts: (type) => type === 'FogMaterial' || type === 'ShaderMaterial',
  decode: ({ type, properties }, follow) => {
    if (type === 'FogMaterial')
      return {
        kind: 'material',
        material: decodeFogMaterial(properties),
        densityTexture: optionalReference(follow, properties.density_texture),
      };
    const { shader } = properties;
    if (shader === undefined || follow.read(SHADER_MODE, shader).value !== ShaderMode.FOG)
      return { kind: 'default' };
    const text = decodeShaderText(properties, follow);
    return text ? { kind: 'shader', shader: text } : { kind: 'visual', shader };
  },
};
