import { real, variant } from '../../../godot/variant/value/variant';
import { variantToText } from '../../../godot/variant/variantWriter';
import { FOG_MATERIAL_SHADER } from '../../../shaders/fog/fogShaders';
import type { ScopedReference } from '../../reading';
import type { ShaderText } from '../shadermaterial/types';
import type { FogMaterialData } from './types';

/** A FogMaterial as the shader `_update_shader` writes, with its setters' values (fog_material.cpp:37). */
export function fogMaterialText(
  material: FogMaterialData,
  densityTexture: ScopedReference | null
): ShaderText {
  return {
    code: FOG_MATERIAL_SHADER,
    // Godot's generated shader has no path, so a fault names the material's class.
    file: 'FogMaterial',
    parameters: {
      density: variantToText(real(material.density)),
      albedo: variantToText(variant('COLOR', material.albedo)),
      emission: variantToText(variant('COLOR', material.emission)),
      height_falloff: variantToText(real(material.heightFalloff)),
      edge_fade: variantToText(real(material.edgeFade)),
    },
    textures: densityTexture ? { density_texture: densityTexture } : {},
  };
}
