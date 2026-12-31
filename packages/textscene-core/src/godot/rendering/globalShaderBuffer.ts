import type { Variant } from '../variant/value/variant.js';

/** `rendering/limits/global_shader_variables/buffer_size`'s default slots (`rendering_server.cpp:3818`). */
export const DEFAULT_GLOBAL_SHADER_BUFFER_SIZE = 65536;

/** The smallest buffer a RenderingDevice renderer makes (`material_storage.cpp:1318`). */
export const MIN_RD_GLOBAL_SHADER_BUFFER_SIZE = 4096;

/** The smallest buffer gl_compatibility makes (`drivers/gles3/storage/material_storage.cpp:1150`). */
export const MIN_GLES3_GLOBAL_SHADER_BUFFER_SIZE = 16;

/** `ShaderLanguage::MAX_INSTANCE_UNIFORM_INDICES` (`shader_language.h:348`): the slots of one instance. */
export const MAX_INSTANCE_UNIFORM_INDICES = 16;

/** `BUFFER_DIRTY_REGION_SIZE` (`material_storage.h:153`): the slots one dirty region covers. */
export const BUFFER_DIRTY_REGION_SIZE = 1024;

/** `RS::GlobalShaderParameterType`, by the name `project.godot` writes (`material_storage.cpp:1767-1797`). */
export const GLOBAL_SHADER_PARAMETER_TYPES = [
  'bool',
  'bvec2',
  'bvec3',
  'bvec4',
  'int',
  'ivec2',
  'ivec3',
  'ivec4',
  'rect2i',
  'uint',
  'uvec2',
  'uvec3',
  'uvec4',
  'float',
  'vec2',
  'vec3',
  'vec4',
  'color',
  'rect2',
  'mat2',
  'mat3',
  'mat4',
  'transform_2d',
  'transform',
  'sampler2D',
  'sampler2DArray',
  'sampler3D',
  'samplerCube',
  'samplerExternalOES',
] as const;

export type GlobalShaderParameterType = (typeof GLOBAL_SHADER_PARAMETER_TYPES)[number];

/** The texture each sampler type of a global reads, as its `sampler` uniform of the same name does. */
export const GLOBAL_TEXTURE_KINDS = {
  sampler2D: 'flat',
  sampler2DArray: 'layers',
  sampler3D: 'volume',
  samplerCube: 'cube',
  samplerExternalOES: 'flat',
} as const;

/** `RS::GLOBAL_VAR_TYPE_SAMPLER2D` and the types past it take a texture, not slots of the buffer. */
export const isTextureParameterType = (
  type: GlobalShaderParameterType
): type is keyof typeof GLOBAL_TEXTURE_KINDS => Object.hasOwn(GLOBAL_TEXTURE_KINDS, type);

/** A global shader parameter as a project declares it. A sampler's value is the path of its texture. */
export interface GlobalShaderParameter {
  readonly name: string;
  readonly type: GlobalShaderParameterType;
  readonly value: Variant;
}

/** What a project's global shader buffer is made from. */
export interface GlobalBufferSettings {
  readonly bufferSize: number;
  // material_storage.cpp:1756
  readonly globals: readonly GlobalShaderParameter[];
  readonly linearisesInstanceColours: boolean;
}

export type InstanceColourRule = Pick<GlobalBufferSettings, 'linearisesInstanceColours'>;

/** Equal for settings of equal values. An INT holds a bigint, which JSON cannot write. */
export const globalBufferKey = (settings: GlobalBufferSettings): string =>
  JSON.stringify(settings, (_, value: unknown) => (typeof value === 'bigint' ? `${value}n` : value));
