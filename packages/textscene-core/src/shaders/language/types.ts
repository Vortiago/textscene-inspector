/** A Godot type name, `float` or `ivec3`. */
export type ValueType = string;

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
      const name = columns === rows ? `mat${columns}` : `mat${columns}x${rows}`;
      entries.push([name, { scalar: 'float', lanes: columns * rows, columns, rows }]);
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

/** Whether `type` reads a multisample texture: `sampler2DMS`, `texture2DMSArray`. */
export const isMultisampleType = (type: string): boolean => /2DMS(Array)?$/.test(type);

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
