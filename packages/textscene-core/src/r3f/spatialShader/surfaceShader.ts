import type { BaseMaterialProperties } from '../../resources/materials/material/types';
import type { ShaderText, ShaderTextureReference } from '../../resources/materials/shadermaterial/types';
import { generatedMaterial, type DepthVertex } from '../../shaders/material/baseMaterialShader';
import { textureParameterOf } from '../../shaders/material/materialParameters';
import type { SamplerValue } from '../../shaders/uniforms/samplerUniform';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';
import { parameterVariants } from '../../shaders/uniforms/materialParameters';
import { variant } from '../../godot/variant/value/variant';
import { perObject } from '@textscene/utils/perObject';
import type { SlotState } from '../shaderTextures/shaderTextures';
import { ALBEDO_TEXTURE_SIZE_PARAMETER } from '../../godot/scene/baseMaterial3D';
import { DEFAULT_MATERIAL_SHADER } from '../../godot/rendering/materials/defaultMaterial';

/** What a spatial surface draws through a shader: a ShaderMaterial, a BaseMaterial3D or Godot's default. */
export type SurfaceShaderSource =
  | { readonly shader: ShaderText; readonly renderPriority: number }
  | { readonly baseMaterial: BaseMaterialProperties }
  | { readonly defaultMaterial: ShaderText };

/** Godot's default material: its default shader, with no parameters. */
export const GODOT_DEFAULT_SOURCE: SurfaceShaderSource = {
  defaultMaterial: {
    code: DEFAULT_MATERIAL_SHADER,
    file: 'the default 3D material',
    parameters: {},
    textures: {},
  },
};

/** What a surface draws for a texture that never draws: a lit magenta StandardMaterial3D. */
export const MISSING_TEXTURE_SOURCE: SurfaceShaderSource = {
  baseMaterial: {
    materialClass: 'StandardMaterial3D',
    address: null,
    properties: { albedo_color: 'Color(1, 0, 1, 1)' },
    resources: {},
  },
};

/** What a fault names a shader Godot generates for: a BaseMaterial3D's class, or its default material. */
type GeneratedFor = BaseMaterialProperties['materialClass'] | 'default material';

/** A spatial shader's text, and what its material gives each parameter. */
export interface SurfaceShader {
  readonly code: string;
  /** The address a fault names. */
  readonly file: string;
  /** The material whose shader Godot generates, or null for a user's ShaderMaterial. */
  readonly generatedFor: GeneratedFor | null;
  readonly depthVertex?: DepthVertex;
  readonly textures: Readonly<Record<string, ShaderTextureReference>>;
  /** The value of each parameter, with the textures and the sizes their slots report once they load. */
  parametersWith(
    textures: Readonly<Record<string, SamplerValue>>,
    slots: ReadonlyMap<string, SlotState>
  ): Readonly<Record<string, ParameterValue>>;
}

const shaderMaterialSurfaceOf = perObject(shaderMaterialSurface);
const baseMaterial3DSurfaceOf = perObject((base: BaseMaterialProperties) =>
  baseMaterial3DSurface(base, false)
);
const physicalSurfaceOf = perObject((base: BaseMaterialProperties) => baseMaterial3DSurface(base, true));
const defaultMaterialSurfaceOf = perObject((text: ShaderText): SurfaceShader => ({
  ...shaderMaterialSurface(text),
  generatedFor: 'default material',
}));

/** The shader `source` draws, its parameters read once for the surfaces that share one material. */
export function surfaceShaderOf(source: SurfaceShaderSource, physical = false): SurfaceShader {
  if ('shader' in source) return shaderMaterialSurfaceOf(source.shader);
  if ('defaultMaterial' in source) return defaultMaterialSurfaceOf(source.defaultMaterial);
  return physical ? physicalSurfaceOf(source.baseMaterial) : baseMaterial3DSurfaceOf(source.baseMaterial);
}

function shaderMaterialSurface({ code, file, parameters, textures }: ShaderText): SurfaceShader {
  const values = parameterVariants(parameters);
  return {
    code,
    file,
    generatedFor: null,
    textures,
    parametersWith: (loaded) => ({ ...values, ...loaded }),
  };
}

function baseMaterial3DSurface(
  { materialClass, address, properties, resources }: BaseMaterialProperties,
  physical: boolean
): SurfaceShader {
  const { surface, depthVertex } = generatedMaterial(materialClass, properties, resources, physical);
  const { code, parameters, textures } = surface;
  return {
    code,
    file: address ?? materialClass,
    generatedFor: materialClass,
    depthVertex,
    textures,
    parametersWith: (loaded, slots) => ({ ...parameters, ...loaded, ...albedoTextureSize(slots) }),
  };
}

const ALBEDO_SAMPLER = textureParameterOf('albedo_texture')!;

/** `set_texture` gives the albedo's own `get_width` and `get_height` here (`material.cpp:2545`). */
function albedoTextureSize(slots: ReadonlyMap<string, SlotState>): Record<string, ParameterValue> {
  const size = slots.get(ALBEDO_SAMPLER)?.reportedSize;
  if (!size) return {};
  return { [ALBEDO_TEXTURE_SIZE_PARAMETER]: variant('VECTOR2I', { x: size.width, y: size.height }) };
}
