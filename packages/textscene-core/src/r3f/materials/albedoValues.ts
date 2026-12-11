import type * as THREE from 'three';
import { ALBEDO_TEXTURE_SIZE_PARAMETER } from '../../godot/scene/baseMaterial3D';
import { textureParameterOf } from '../../shaders/material/materialParameters';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';
import { variant } from '../../godot/variant/value/variant';
import type { ImageSize } from '../../resources/formats/image/imageSize';

const ALBEDO_SAMPLER = textureParameterOf('albedo_texture')!;

/**
 * The albedo texture a node sets on its material, with the size Godot reports for it (`sprite_3d.cpp:306`).
 * @canonical The albedo parameters a node or an import sets on the material it builds
 */
export function albedoValues(
  texture: THREE.Texture,
  size: ImageSize = texture.image as ImageSize
): Record<string, ParameterValue> {
  return {
    [ALBEDO_SAMPLER]: texture,
    [ALBEDO_TEXTURE_SIZE_PARAMETER]: variant('VECTOR2I', { x: size.width, y: size.height }),
  };
}
