import type { Variant } from '../../godot/variant/value/variant.js';
import { BillboardMode } from '../../godot/rendering/materials/billboardMode.js';
import { MaterialFeature, MaterialFlag } from '../../godot/rendering/materials/materialFeatures.js';
import { fragmentFunction, helperFunctions } from './fragmentFunction.js';
import { keyText, type MaterialKey } from './materialKey.js';
import { materialParameters, textureParameterOf } from './materialParameters.js';
import { materialStateOf, type MaterialClass } from './materialProperties.js';
import { materialSettingsOf } from './materialSettings.js';
import { materialUniforms } from './materialUniforms.js';
import { originComment, renderModes } from './renderModes.js';
import { vertexFunction } from './vertexFunction.js';

/** The bound on the texts kept, well above the few dozen keys a scene holds. */
export const CACHED_TEXTS = 256;

/** Written only by `shaderTextOf`, most recently read last. It drops the oldest past `CACHED_TEXTS`. */
const textsByKey = new Map<string, string>();

/**
 * The shading language text `BaseMaterial3D::_update_shader` writes for key `key` (`material.cpp:685`).
 * @canonical Write the shader text of a StandardMaterial3D or an ORMMaterial3D.
 */
export function shaderTextOf(key: MaterialKey): string {
  const id = keyText(key);
  const text = textsByKey.get(id) ?? writeShaderText(key);
  textsByKey.delete(id);
  textsByKey.set(id, text);
  if (textsByKey.size > CACHED_TEXTS) textsByKey.delete(textsByKey.keys().next().value!);
  return text;
}

function writeShaderText(key: MaterialKey): string {
  return (
    originComment(key) +
    renderModes(key) +
    materialUniforms(key) +
    vertexFunction(key) +
    helperFunctions(key) +
    fragmentFunction(key)
  );
}

/** A BaseMaterial3D as its shader draws it: Godot's text, and the value of each of its parameters. */
export interface BaseMaterialSurface<Texture> {
  readonly code: string;
  readonly parameters: Readonly<Record<string, Variant>>;
  /** Each texture of the material, under its sampler parameter's name. */
  readonly textures: Readonly<Record<string, Texture>>;
}

/**
 * The shader of a `materialClass` whose file writes `properties`, with `textures` by property.
 * @param physical Pass true for Godot's `use_physical_light_units` to multiply emission energy by
 * `emission_intensity` in nits. Omit it or pass false for unitless emission. Camera exposure is separate.
 */
export function baseMaterialSurface<Texture>(
  materialClass: MaterialClass,
  properties: Readonly<Record<string, string>>,
  textures: Readonly<Record<string, Texture>>,
  physical = false
): BaseMaterialSurface<Texture> {
  return generatedMaterial(materialClass, properties, textures, physical).surface;
}

export type DepthVertex = 'mesh' | 'billboard' | 'scaled-billboard';

// material.cpp:1087,1823,1852
function depthVertexOf({
  proximityFade,
  features,
  flags,
  grow,
  billboardMode,
}: MaterialKey): DepthVertex | undefined {
  if (!proximityFade || features.has(MaterialFeature.REFRACTION)) return;
  if (
    grow ||
    flags.has(MaterialFlag.FIXED_SIZE) ||
    flags.has(MaterialFlag.USE_POINT_SIZE) ||
    flags.has(MaterialFlag.USE_Z_CLIP_SCALE) ||
    flags.has(MaterialFlag.USE_FOV_OVERRIDE)
  )
    return;
  if (billboardMode === BillboardMode.BILLBOARD_DISABLED) return 'mesh';
  if (billboardMode === BillboardMode.BILLBOARD_ENABLED) {
    return flags.has(MaterialFlag.BILLBOARD_KEEP_SCALE) ? 'scaled-billboard' : 'billboard';
  }
}

export function generatedMaterial<Texture>(
  materialClass: MaterialClass,
  properties: Readonly<Record<string, string>>,
  textures: Readonly<Record<string, Texture>>,
  physical = false
): { surface: BaseMaterialSurface<Texture>; depthVertex: DepthVertex | undefined } {
  const state = materialStateOf(materialClass, materialSettingsOf(properties));
  return {
    depthVertex: depthVertexOf(state.key),
    surface: {
      code: shaderTextOf(state.key),
      parameters: materialParameters(state, physical),
      textures: texturesByParameter(textures),
    },
  };
}

function texturesByParameter<Texture>(
  byProperty: Readonly<Record<string, Texture>>
): Record<string, Texture> {
  const textures: Record<string, Texture> = {};
  for (const [property, texture] of Object.entries(byProperty)) {
    const parameter = textureParameterOf(property);
    if (parameter) textures[parameter] = texture;
  }
  return textures;
}
