import { narrowFloatToInt32 } from './intReader.js';
import { doubleToInt64 } from './cInteger.js';
import { toInt32 } from './intWidth.js';
import { VARIANT_TYPE } from './variantType.js';
import { classInheritanceChain } from '../classdb/classBaseTypes.js';
import {
  COMPONENT_COUNTS,
  PACKED_ELEMENT_TYPES,
  componentsOf,
  isComponentType,
  isPackedNumberType,
  nodePathValue,
  packedElements,
  type ComponentType,
  type ContainerType,
  type PackedNumberType,
  type VariantValue,
} from './variantValue.js';
import { stringToInt64 } from '../string/string.js';
import { stringToDouble } from '../string/strtod.js';
import { colorFromString } from '../math/color.js';
import { basisFromQuaternion, basisGetQuaternion, type BasisComponents } from '../math/basis.js';
import { stringify } from './variantStringify.js';

const T = VARIANT_TYPE;

/** The types a setter of each type takes as valid besides its own (`variant.cpp:549-813`). */
const STRICT_SOURCES: Readonly<Partial<Record<number, readonly number[]>>> = {
  [T.BOOL]: [T.INT, T.FLOAT],
  [T.INT]: [T.BOOL, T.FLOAT],
  [T.FLOAT]: [T.BOOL, T.INT],
  [T.STRING]: [T.NODE_PATH, T.STRING_NAME],
  [T.VECTOR2]: [T.VECTOR2I],
  [T.VECTOR2I]: [T.VECTOR2],
  [T.RECT2]: [T.RECT2I],
  [T.RECT2I]: [T.RECT2],
  [T.TRANSFORM2D]: [T.TRANSFORM3D],
  [T.VECTOR3]: [T.VECTOR3I],
  [T.VECTOR3I]: [T.VECTOR3],
  [T.VECTOR4]: [T.VECTOR4I],
  [T.VECTOR4I]: [T.VECTOR4],
  [T.QUATERNION]: [T.BASIS],
  [T.BASIS]: [T.QUATERNION],
  [T.TRANSFORM3D]: [T.TRANSFORM2D, T.QUATERNION, T.BASIS, T.PROJECTION],
  [T.PROJECTION]: [T.TRANSFORM3D],
  [T.COLOR]: [T.STRING, T.INT],
  [T.RID]: [T.OBJECT],
  [T.STRING_NAME]: [T.STRING],
  [T.NODE_PATH]: [T.STRING],
  [T.ARRAY]: [
    T.PACKED_BYTE_ARRAY,
    T.PACKED_INT32_ARRAY,
    T.PACKED_INT64_ARRAY,
    T.PACKED_FLOAT32_ARRAY,
    T.PACKED_FLOAT64_ARRAY,
    T.PACKED_STRING_ARRAY,
    T.PACKED_COLOR_ARRAY,
    T.PACKED_VECTOR2_ARRAY,
    T.PACKED_VECTOR3_ARRAY,
    T.PACKED_VECTOR4_ARRAY,
  ],
  [T.PACKED_BYTE_ARRAY]: [T.ARRAY],
  [T.PACKED_INT32_ARRAY]: [T.ARRAY],
  [T.PACKED_INT64_ARRAY]: [T.ARRAY],
  [T.PACKED_FLOAT32_ARRAY]: [T.ARRAY],
  [T.PACKED_FLOAT64_ARRAY]: [T.ARRAY],
  [T.PACKED_STRING_ARRAY]: [T.ARRAY],
  [T.PACKED_VECTOR2_ARRAY]: [T.ARRAY],
  [T.PACKED_VECTOR3_ARRAY]: [T.ARRAY],
  [T.PACKED_COLOR_ARRAY]: [T.ARRAY],
  [T.PACKED_VECTOR4_ARRAY]: [T.ARRAY],
};

/** `Variant::can_convert_strict`: whether a setter of type `to` reports a value of type `from` valid. */
export function canConvertStrict(from: number, to: number): boolean {
  if (from === to || to === T.NIL) return true;
  if (from === T.NIL) return to === T.OBJECT;
  return STRICT_SOURCES[to]?.includes(from) ?? false;
}

export type ArrayValue = Extract<VariantValue, { type: typeof T.ARRAY }>;

// array.cpp:232-266 and dictionary.cpp:466-494 validate every element before committing an assignment.
export function canAssignTypedElement(value: VariantValue, target: ContainerType | undefined): boolean {
  if (!target) return true;
  if ('builtin' in target) return canConvertStrict(value.type, target.builtin);
  if (value.type === T.NIL) return true;
  // Only nil is known to fit before the script validity and the object’s script are available.
  if ('unverifiedScript' in target || value.type !== T.OBJECT) return false;
  const className = value.className ?? value.resource?.className;
  return className === undefined || classInheritanceChain(className).includes(target.className);
}

/** @canonical Whether a file array can take all of its elements (`array.cpp:253-266`). */
export function canAssignArrayElements(value: ArrayValue): boolean {
  return value.elements.every((element) => canAssignTypedElement(element, value.elementType));
}

type ElementAssignment = (value: VariantValue, target?: ContainerType) => VariantValue;

/** @canonical The elements a typed file array retains after assignment (`variant_parser.cpp:1407`). */
export function assignedArray(
  value: VariantValue,
  assign: ElementAssignment = assignedElement
): VariantValue {
  if (value.type !== T.ARRAY || !value.elementType) return value;
  const type = value.elementType;
  const elements = canAssignArrayElements(value)
    ? value.elements.map((element) => assign(element, type))
    : [];
  return { ...value, elements };
}

// array.cpp:232-266 preserves nil and object references when it validates a class constraint.
export function assignedElement(value: VariantValue, target?: ContainerType): VariantValue {
  return target && 'builtin' in target && target.builtin !== T.OBJECT
    ? castVariant(value, target.builtin)
    : value;
}

/** What each component type holds when default-constructed. */
const DEFAULT_COMPONENTS: Readonly<Record<ComponentType, readonly number[]>> = {
  [T.VECTOR2]: [0, 0],
  [T.VECTOR2I]: [0, 0],
  [T.RECT2]: [0, 0, 0, 0],
  [T.RECT2I]: [0, 0, 0, 0],
  [T.VECTOR3]: [0, 0, 0],
  [T.VECTOR3I]: [0, 0, 0],
  [T.TRANSFORM2D]: [1, 0, 0, 1, 0, 0],
  [T.VECTOR4]: [0, 0, 0, 0],
  [T.VECTOR4I]: [0, 0, 0, 0],
  [T.PLANE]: [0, 0, 0, 0],
  [T.QUATERNION]: [0, 0, 0, 1],
  [T.AABB]: [0, 0, 0, 0, 0, 0],
  [T.BASIS]: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [T.TRANSFORM3D]: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  [T.PROJECTION]: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  [T.COLOR]: [0, 0, 0, 1],
};

/** The vector families whose members cast into each other component by component. */
const VECTORS: readonly ComponentType[] = [
  T.VECTOR2,
  T.VECTOR2I,
  T.VECTOR3,
  T.VECTOR3I,
  T.VECTOR4,
  T.VECTOR4I,
];
const INTEGER_TYPES: ReadonlySet<number> = new Set([T.VECTOR2I, T.VECTOR3I, T.VECTOR4I, T.RECT2I]);

/** A real component as a `real_t` field stores it. */
function real(value: number): number {
  return Math.fround(value);
}

function componentsAs(type: ComponentType, values: readonly number[]): VariantValue {
  return { type, value: values.map(INTEGER_TYPES.has(type) ? narrowFloatToInt32 : real) };
}

/** `Transform3D(Basis, Vector3())` of the nine row-major components of a basis. */
function transformOfBasis(basis: readonly number[]): number[] {
  return [...basis, 0, 0, 0];
}

function basisOfQuaternion([x, y, z, w]: readonly number[]): readonly number[] {
  return basisFromQuaternion({ x: x!, y: y!, z: z!, w: w! });
}

/** The `Transform3D` a Transform2D casts to (`variant.cpp:1928-1937`). */
function transformOf2D([xx, xy, yx, yy, ox, oy]: readonly number[]): number[] {
  return [xx!, yx!, 0, xy!, yy!, 0, 0, 0, 1, ox!, oy!, 0];
}

/** `Projection::operator Transform3D` (`projection.cpp:937-958`). */
function transformOfProjection(m: readonly number[]): number[] {
  return [m[0]!, m[4]!, m[8]!, m[1]!, m[5]!, m[9]!, m[2]!, m[6]!, m[10]!, m[12]!, m[13]!, m[14]!];
}

/** `Projection(const Transform3D &)` (`projection.cpp:960-980`). */
function projectionOfTransform(t: readonly number[]): number[] {
  return [t[0]!, t[3]!, t[6]!, 0, t[1]!, t[4]!, t[7]!, 0, t[2]!, t[5]!, t[8]!, 0, t[9]!, t[10]!, t[11]!, 1];
}

/** `Variant::operator Transform3D` (`variant.cpp:1920-1942`), as the source's components. */
function transformComponents(value: VariantValue): readonly number[] | undefined {
  const components = componentsOf(value);
  if (!components) return undefined;
  switch (value.type) {
    case T.TRANSFORM3D:
      return components;
    case T.BASIS:
      return transformOfBasis(components);
    case T.QUATERNION:
      return transformOfBasis(basisOfQuaternion(components));
    case T.TRANSFORM2D:
      return transformOf2D(components);
    case T.PROJECTION:
      return transformOfProjection(components);
  }
  return undefined;
}

/** `Variant::operator T()` for the component types, or undefined where it answers `T()`. */
function castComponents(value: VariantValue, to: ComponentType): readonly number[] | undefined {
  const components = componentsOf(value);
  if (VECTORS.includes(to) && components && VECTORS.includes(value.type as ComponentType)) {
    const count = COMPONENT_COUNTS[to];
    return Array.from({ length: count }, (_, i) => components[i] ?? 0);
  }
  switch (to) {
    case T.RECT2:
    case T.RECT2I:
      return value.type === T.RECT2 || value.type === T.RECT2I ? components : undefined;
    case T.BASIS:
      if (value.type === T.BASIS) return components;
      if (value.type === T.QUATERNION) return basisOfQuaternion(components!);
      return value.type === T.TRANSFORM3D ? components!.slice(0, 9) : undefined;
    case T.QUATERNION: {
      if (value.type === T.QUATERNION) return components;
      const basis =
        value.type === T.BASIS || value.type === T.TRANSFORM3D ? components!.slice(0, 9) : undefined;
      if (!basis) return undefined;
      const { x, y, z, w } = basisGetQuaternion(basis as unknown as BasisComponents);
      return [x, y, z, w];
    }
    case T.TRANSFORM3D:
      return transformComponents(value);
    case T.PROJECTION: {
      if (value.type === T.PROJECTION) return components;
      const transform = transformComponents(value);
      return transform && projectionOfTransform(transform);
    }
    case T.TRANSFORM2D: {
      if (value.type === T.TRANSFORM2D) return components;
      if (value.type !== T.TRANSFORM3D) return undefined;
      const t = components!;
      return [t[0]!, t[3]!, t[1]!, t[4]!, t[9]!, t[10]!];
    }
    case T.COLOR:
      if (value.type === T.COLOR) return components;
      if (value.type === T.STRING) {
        const { r, g, b, a } = colorFromString(value.value);
        return [r, g, b, a];
      }
      return value.type === T.INT
        ? hexColor(value.exactInteger ? Number(BigInt.asUintN(32, BigInt(value.exactInteger))) : value.value)
        : undefined;
  }
  return value.type === to ? components : undefined;
}

/** `Color::hex` of an `int` (`color.cpp:89-101`): 0xRRGGBBAA. */
function hexColor(value: number): number[] {
  const packed = toInt32(value) >>> 0;
  return [packed >>> 24, (packed >>> 16) & 0xff, (packed >>> 8) & 0xff, packed & 0xff].map((c) => c / 255);
}

/** `Variant::booleanize`: `!is_zero()`. */
function truthy(value: VariantValue): boolean {
  switch (value.type) {
    case T.NIL:
      return false;
    case T.BOOL:
      return value.value;
    case T.INT:
    case T.FLOAT:
    case T.RID:
      return value.value !== 0;
    case T.STRING:
    case T.STRING_NAME:
    case T.NODE_PATH:
      return value.value !== '';
    case T.OBJECT:
      return value.resource !== undefined || value.className !== undefined;
    case T.CALLABLE:
    case T.SIGNAL:
      return false;
    case T.ARRAY:
      return value.elements.length > 0;
    case T.DICTIONARY:
      return value.entries.length > 0;
  }
  const components = componentsOf(value);
  if (components) return components.some((c, i) => c !== DEFAULT_COMPONENTS[value.type as ComponentType][i]);
  return (value as { value: readonly unknown[] }).value.length > 0;
}

/** @canonical Cast a decoded Variant to a FLOAT setter argument (variant.h:380-396). */
export function toFloat(value: VariantValue): number {
  switch (value.type) {
    case T.BOOL:
      return value.value ? 1 : 0;
    case T.INT:
    case T.FLOAT:
      return value.value;
    case T.STRING:
      return stringToDouble(value.value);
  }
  return 0;
}

/** The int64 a file argument becomes under Variant::_to_int (variant.h:361-377). */
function intArgument(value: VariantValue): Extract<VariantValue, { type: typeof T.INT }> {
  if (value.type === T.INT) return value;
  if (value.type === T.STRING) return int64Value(stringToInt64(value.value));
  if (value.type === T.FLOAT) return int64Value(doubleToInt64(value.value));
  return { type: T.INT, value: Number(value.type === T.BOOL && value.value) };
}

function int64Value(exact: bigint): Extract<VariantValue, { type: typeof T.INT }> {
  const n = Number(exact);
  return Number.isSafeInteger(n)
    ? { type: T.INT, value: n }
    : { type: T.INT, value: n, exactInteger: String(exact) };
}

/** @canonical The elements a Variant passes to an Array setter argument (variant.cpp:2135-2141) */
export function arrayElements(value: VariantValue): readonly VariantValue[] {
  if (value.type === T.ARRAY) return value.elements;
  return isPackedNumberType(value.type) || value.type === T.PACKED_STRING_ARRAY ? packedElements(value) : [];
}

/** A packed array of `type` from Variants, each element cast as `Vector::set(i, Variant)` casts it. */
function packedOf(type: number, elements: readonly VariantValue[]): VariantValue {
  if (type === T.PACKED_STRING_ARRAY) return { type, value: elements.map(stringify) };
  const elementType = PACKED_ELEMENT_TYPES[type as PackedNumberType];
  if (elementType === T.INT) {
    const exactIntegers: Record<number, string> = {};
    const numbers = elements.map((element, index) => {
      if (element.type === T.FLOAT && type !== T.PACKED_INT64_ARRAY) {
        const n = narrowFloatToInt32(element.value);
        return type === T.PACKED_BYTE_ARRAY ? n & 0xff : n;
      }
      const integer = intArgument(element);
      if (integer.exactInteger) {
        const exact = BigInt(integer.exactInteger);
        if (type === T.PACKED_BYTE_ARRAY) return Number(BigInt.asUintN(8, exact));
        if (type === T.PACKED_INT32_ARRAY) return Number(BigInt.asIntN(32, exact));
        exactIntegers[index] = integer.exactInteger;
      }
      if (type === T.PACKED_BYTE_ARRAY) return integer.value & 0xff;
      if (type === T.PACKED_INT32_ARRAY) return toInt32(integer.value);
      return integer.value;
    });
    return Object.keys(exactIntegers).length
      ? { type: T.PACKED_INT64_ARRAY, value: numbers, exactIntegers }
      : { type: type as PackedNumberType, value: numbers };
  }
  const numbers = elements.flatMap((element) => {
    const cast = castVariant(element, elementType) as { value: number | readonly number[] };
    return typeof cast.value === 'number' ? [cast.value] : cast.value;
  });
  return {
    type: type as PackedNumberType,
    value: type === T.PACKED_FLOAT32_ARRAY ? numbers.map(real) : numbers,
  };
}

/** `Variant::operator T()`: what a setter of type `to` receives. A Nil argument type takes any value. */
export function castVariant(value: VariantValue, to: number): VariantValue {
  if (value.type === to || to === T.NIL) return value;
  if (isComponentType(to)) return componentsAs(to, castComponents(value, to) ?? DEFAULT_COMPONENTS[to]);
  switch (to) {
    case T.BOOL:
      return { type: T.BOOL, value: truthy(value) };
    case T.INT:
      return intArgument(value);
    case T.FLOAT:
      return { type: T.FLOAT, value: toFloat(value) };
    case T.STRING:
      return { type: T.STRING, value: stringify(value) };
    case T.STRING_NAME:
      return { type: to, value: value.type === T.STRING ? value.value : '' };
    case T.NODE_PATH:
      return nodePathValue(value.type === T.STRING ? value.value : '');
    case T.RID:
      return { type: T.RID, value: 0 };
    case T.OBJECT:
      return { type: T.OBJECT };
    case T.CALLABLE:
    case T.SIGNAL:
      return { type: to };
    case T.DICTIONARY:
      return { type: T.DICTIONARY, entries: [] };
    case T.ARRAY:
      return { type: T.ARRAY, elements: arrayElements(value) };
  }
  return packedOf(to, arrayElements(value));
}
