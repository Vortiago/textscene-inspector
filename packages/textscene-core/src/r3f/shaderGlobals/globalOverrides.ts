import { isTextureParameterType, type GlobalShaderParameter } from '../../godot/rendering/globalShaderBuffer';
import { resourceRef } from '../../godot/variant/resourceRef';
import { textToVariant } from '../../godot/variant/reader/variantReader';
import type { Variant } from '../../godot/variant/value/variant';
import { projectSettingReference } from '../../resources/reading';
import type { ShaderTextureReference } from '../../resources/materials/shadermaterial/types';
import type { GlobalParameterValue } from '../../shaders/uniforms/globalParameters';
import type { GlobalOverrides } from '../../shaders/uniforms/projectGlobals';
import type { Texture } from 'three';
import type { SamplerValue } from '../../shaders/uniforms/samplerUniform';
import type { ShaderSampler } from '../../shaders/uniforms/shaderSamplers';
import { textureKindOf, type ValueType } from '../../shaders/language/types';
import type { ShaderTextures } from '../shaderTextures/shaderTextures';

/** The values of `params` that name no resource, whose texture loads apart. */
export function overrideVariants(params: Readonly<Record<string, string>>): Map<string, Variant> {
  return new Map(
    Object.entries(params).flatMap(([name, text]) => (resourceRef(text) ? [] : [[name, textToVariant(text)]]))
  );
}

/** The texture `pick` names for each texture global, plain: a `source_color` decodes its own. */
export function globalTextures(
  globals: readonly GlobalShaderParameter[],
  pick: (global: GlobalShaderParameter) => ShaderTextureReference | undefined
): ShaderTextures {
  const references: Record<string, ShaderTextureReference> = {};
  const samplers: Record<string, ShaderSampler> = {};
  for (const global of globals) {
    const reference = isTextureParameterType(global.type) ? pick(global) : undefined;
    if (!reference) continue;
    references[global.name] = reference;
    samplers[global.name] = { kind: textureKindOf(global.type as ValueType), isColor: false };
  }
  return { references, samplers };
}

/** The project's file of each texture global: an empty path names none (`material_storage.cpp:1817`). */
export const projectGlobalTextures = (globals: readonly GlobalShaderParameter[]): ShaderTextures =>
  globalTextures(globals, ({ value }) =>
    value.type === 'STRING' && value.value !== '' ? projectSettingReference(value.value) : undefined
  );

/** A global's texture from a loaded sampler value: a global holds one texture, never an array. */
export const globalTexture = (value: SamplerValue | undefined): Texture | null =>
  value && !Array.isArray(value) ? (value as Texture) : null;

/** The loaded texture of each name in `textures`, beside the Variant overrides. */
export function withTextures(
  variants: ReadonlyMap<string, Variant>,
  textures: Readonly<Record<string, SamplerValue>>
): GlobalOverrides {
  const loaded = Object.entries(textures).flatMap(([name, value]) => {
    const texture = globalTexture(value);
    return texture ? [[name, texture] as const] : [];
  });
  return new Map<string, GlobalParameterValue>([...variants, ...loaded]);
}
