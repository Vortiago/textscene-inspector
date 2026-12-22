/** A Godot type name, `float` or `ivec3`. */
export type ValueType = string;

/** `mat3` for a square matrix and `mat3x4` for another, `f16mat` in place of `mat` for half floats. */
export const matrixName = (columns: number, rows: number, prefix = 'mat'): string =>
  columns === rows ? `${prefix}${columns}` : `${prefix}${columns}x${rows}`;

export type ScalarKind = 'bool' | 'int' | 'uint' | 'float';

export interface TypeShape {
  readonly scalar: ScalarKind;
  /** Every lane, a matrix's columns one after the other. */
  readonly lanes: number;
  /** The column count of a matrix. A scalar or a vector has none. */
  readonly columns?: number;
  /** The row count of a matrix: the length of one column. A scalar or a vector has none. */
  readonly rows?: number;
}

const VECTOR_PREFIX: Readonly<Record<ScalarKind, string>> = {
  bool: 'bvec',
  int: 'ivec',
  uint: 'uvec',
  float: 'vec',
};

function shapes(): Map<ValueType, TypeShape> {
  const entries: [ValueType, TypeShape][] = [];
  for (const scalar of ['bool', 'int', 'uint', 'float'] as const) {
    entries.push([scalar, { scalar, lanes: 1 }]);
    for (const lanes of [2, 3, 4]) entries.push([`${VECTOR_PREFIX[scalar]}${lanes}`, { scalar, lanes }]);
  }
  for (const columns of [2, 3, 4])
    for (const rows of [2, 3, 4]) {
      entries.push([matrixName(columns, rows), { scalar: 'float', lanes: columns * rows, columns, rows }]);
    }
  return new Map(entries);
}

const SHAPES = shapes();

/**
 * The shape of a type that holds values, or nothing for `void`, a sampler or a struct.
 * @perFrame
 */
export const shapeOf = (type: ValueType): TypeShape | undefined => SHAPES.get(type);

/** Whether `type` is a sampler: `sampler2D`, `isampler3D`, `samplerCube`, `samplerExternalOES`. */
export const isSamplerType = (type: ValueType): boolean => /^[iu]?sampler/.test(type);

/** Whether `type` is a Vulkan texture with no sampler, as a template declares: `texture2D`, `utexture3D`. */
export const isTextureType = (type: string): boolean => /^[iu]?texture[A-Z0-9]/.test(type);

/** Whether `type` is a storage image: `image2D`, `uimage3D`. */
export const isImageType = (type: string): boolean => /^[iu]?image[A-Z0-9]/.test(type);

const DIMENSIONS = [
  '1D',
  '2D',
  '3D',
  'Cube',
  '2DRect',
  '1DArray',
  '2DArray',
  'CubeArray',
  'Buffer',
  '2DMS',
  '2DMSArray',
];

function opaqueTypes(): Set<string> {
  const types = new Set([
    'sampler',
    'samplerShadow',
    'subpassInput',
    'isubpassInput',
    'usubpassInput',
    'subpassInputMS',
  ]);
  for (const prefix of ['', 'i', 'u'])
    for (const dimension of DIMENSIONS)
      for (const kind of ['sampler', 'texture', 'image']) types.add(`${prefix}${kind}${dimension}`);
  for (const dimension of ['1D', '2D', 'Cube', '2DRect', '1DArray', '2DArray', 'CubeArray'])
    types.add(`sampler${dimension}Shadow`);
  return types;
}

const OPAQUE = opaqueTypes();

/**
 * The exact GLSL names let a struct such as `samplerSettings` keep its value semantics.
 * @canonical Whether a GLSL type is a sampler, texture, image or subpass input
 */
export const isOpaqueType = (type: string): boolean => OPAQUE.has(type);

/** What the name of a sampler, texture or image type says: `uimage2DArray`, `sampler2DMS`, `samplerCube`. */
export interface OpaqueTypeInfo {
  readonly kind: 'sampler' | 'texture' | 'image';
  /** The texture shape: `1D`, `2D`, `3D`, `Cube`, `2DRect` or `Buffer`. */
  readonly texture: string;
  /** The lanes of its size query: one for each axis, a layer count as the last. */
  readonly dimensions: number;
  readonly isArrayed: boolean;
  readonly isMultisample: boolean;
  /** The scalar of a texel: `float`, or `int` and `uint` for an `i` and a `u` prefix. */
  readonly scalar: 'float' | 'int' | 'uint';
}

const OPAQUE_TYPE = /^([iu]?)(sampler|texture|image)(1D|2D|3D|Cube|2DRect|Buffer)(MS)?(Array)?(?:Shadow)?$/;

const TEXEL_SCALARS = { '': 'float', i: 'int', u: 'uint' } as const;

const SIZE_AXES: Readonly<Record<string, number>> = {
  '1D': 1,
  Buffer: 1,
  '2D': 2,
  '2DRect': 2,
  Cube: 2,
  '3D': 3,
};

/**
 * The properties of a sampler, texture or image type, or nothing for any other type.
 * @canonical The properties of a GLSL sampler, texture or image type
 */
export function opaqueTypeInfo(type: ValueType): OpaqueTypeInfo | undefined {
  const match = OPAQUE_TYPE.exec(type);
  if (!match) return undefined;
  const [, prefix, kind, texture, multisample, array] = match;
  return {
    kind: kind as OpaqueTypeInfo['kind'],
    texture: texture!,
    dimensions: SIZE_AXES[texture!]! + (array ? 1 : 0),
    isArrayed: array !== undefined,
    isMultisample: multisample !== undefined,
    scalar: TEXEL_SCALARS[prefix as keyof typeof TEXEL_SCALARS],
  };
}

/**
 * Whether `type` reads a multisample texture: `sampler2DMS`, `texture2DMSArray`.
 * @canonical Whether a GLSL type reads a multisample texture
 */
export const isMultisampleType = (type: ValueType): boolean => opaqueTypeInfo(type)?.isMultisample === true;

/** The texture kind a sampler type reads: 2D, a cube, 3D, 2D layers, or cubes as layers. */
export type TextureKind = 'flat' | 'cube' | 'volume' | 'layers' | 'cubes';

export function textureKindOf(sampler: ValueType): TextureKind {
  if (sampler === 'samplerCube') return 'cube';
  if (sampler === 'samplerCubeArray') return 'cubes';
  if (sampler.endsWith('sampler3D')) return 'volume';
  if (sampler.endsWith('sampler2DArray')) return 'layers';
  return 'flat';
}

/** A depth-compare sampler, which a colour read cannot stand in for. */
export const isShadowSampler = (sampler: ValueType): boolean => sampler.endsWith('Shadow');

/** The type of `lanes` lanes of `scalar`: `float` for one, `vec3` for three. */
export function vectorType(scalar: ScalarKind, lanes: number): ValueType {
  return lanes === 1 ? scalar : `${VECTOR_PREFIX[scalar]}${lanes}`;
}

/** The type `owner[i]` reads: a vector's scalar or a matrix's column, or nothing for a scalar. */
export function elementType(owner: ValueType): ValueType | undefined {
  const shape = shapeOf(owner);
  if (!shape || shape.lanes === 1) return undefined;
  return shape.rows === undefined ? shape.scalar : `vec${shape.rows}`;
}

/** Every vector lane, or a matrix's diagonal, as Godot (`shader_language.cpp:7882`) and GLSL fill it. */
export function filledLanes<T>(value: T, type: ValueType): (T | 0)[] {
  const shape = shapeOf(type)!;
  if (shape.rows === undefined) return Array<T>(shape.lanes).fill(value);
  return Array.from({ length: shape.lanes }, (_, lane) =>
    Math.floor(lane / shape.rows!) === lane % shape.rows! ? value : 0
  );
}
