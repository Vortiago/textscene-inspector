import { srgbToLinear } from '../../godot/math/color.js';
import type { GlobalShaderParameterType } from '../../godot/rendering/globalShaderBuffer.js';
import { castVariant } from '../../godot/variant/construct/variantCast.js';
import { componentsOf, type StructVariant } from '../../godot/variant/value/mathLayout.js';
import type { Variant, VariantTypeName } from '../../godot/variant/value/variant.js';
import { shapeOf, type ScalarKind, type ValueType } from '../language/types.js';
import { basisColumns, padded, valueLanes, type Lanes } from './uniformLanes.js';

/** The lanes of a global's slots, four a slot, and how the buffer holds them. */
export interface GlobalSlots {
  readonly scalar: ScalarKind;
  readonly lanes: Lanes;
}

/** `buffer_elements` (`material_storage.cpp:1620-1634`): the slots of a global that is not a texture. */
export function globalSlotCount(type: GlobalShaderParameterType): number {
  if (type === 'color' || type === 'mat2') return 2;
  if (type === 'mat3' || type === 'transform_2d') return 3;
  if (type === 'mat4' || type === 'transform') return 4;
  return 1;
}

/** The types `convert_to_vector` writes into one slot, read as the shader type of the same name. */
const ONE_SLOT_TYPES: ReadonlySet<GlobalShaderParameterType> = new Set([
  'bool',
  'bvec2',
  'bvec3',
  'bvec4',
  'int',
  'ivec2',
  'ivec3',
  'ivec4',
  'uint',
  'uvec2',
  'uvec3',
  'uvec4',
  'float',
  'vec2',
  'vec3',
  'vec4',
]);

/** `_global_shader_uniform_store_in_buffer` (`material_storage.cpp:1383-1590`). */
export function globalSlots(type: GlobalShaderParameterType, value: Variant): GlobalSlots {
  if (ONE_SLOT_TYPES.has(type)) {
    const vector = type as ValueType;
    const lanes = valueLanes(vector, 0, value, false);
    const { scalar } = shapeOf(vector)!;
    return scalar === 'bool' ? floats(lanes) : { scalar, lanes: padded(lanes, 4) };
  }
  switch (type) {
    case 'rect2i':
      return { scalar: 'int', lanes: components(value, 'RECT2I') };
    case 'rect2':
      return floats(components(value, 'RECT2'));
    case 'color': {
      const raw = components(value, 'COLOR');
      return floats([...raw, ...raw.slice(0, 3).map(srgbToLinear), raw[3]!]);
    }
    case 'mat2': {
      const [a = 0, b = 0, c = 0, d = 0] = castVariant(value, 'PACKED_FLOAT32_ARRAY').value as number[];
      return floats([a, b, 0, 0, c, d, 0, 0]);
    }
    case 'mat3':
      return floats(columns(basisColumns(components(value, 'BASIS'))));
    case 'mat4':
      return floats(components(value, 'PROJECTION'));
    case 'transform_2d': {
      const [a, b, c, d, x, y] = components(value, 'TRANSFORM2D');
      return floats([a!, b!, 0, 0, c!, d!, 0, 0, x!, y!, 1, 0]);
    }
    case 'transform': {
      const parts = components(value, 'TRANSFORM3D');
      return floats([...columns(basisColumns(parts.slice(0, 9))), ...parts.slice(9), 1]);
    }
    default:
      throw new Error(`expected a global type the buffer holds, got ${type}`);
  }
}

const floats = (lanes: Lanes): GlobalSlots => ({
  scalar: 'float',
  lanes: padded(lanes, Math.ceil(lanes.length / 4) * 4),
});

const components = (value: Variant, type: VariantTypeName): number[] =>
  componentsOf(castVariant(value, type) as StructVariant).map(Math.fround);

/** Three columns of three, each padded to a slot. */
const columns = (lanes: readonly number[]): Lanes =>
  [0, 1, 2].flatMap((column) => [...lanes.slice(column * 3, column * 3 + 3), 0]);
