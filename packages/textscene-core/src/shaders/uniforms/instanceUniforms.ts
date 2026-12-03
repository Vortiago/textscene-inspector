import type * as THREE from 'three';
import { defaultValue } from '../../godot/variant/value/defaultValue.js';
import { structOf } from '../../godot/variant/value/mathLayout.js';
import { NIL, variant, type Variant, type VariantTypeName } from '../../godot/variant/value/variant.js';
import type { Scalar, UniformNode, ValueType } from '../language/shaderTree.js';
import { shapeOf } from '../language/types.js';
import { TEXEL_WORDS } from '../template/rowStore.js';
import {
  globalShaderUniforms,
  MAX_INSTANCE_UNIFORM_INDICES,
  type GlobalShaderUniforms,
} from './globalShaderUniforms.js';
import { valueLanes } from './uniformLanes.js';

/** One `instance` uniform of an instance's materials: `InstanceUniforms::Item` (`instance_uniforms.h`). */
interface Item {
  /** The uniform's `instance_index`, or -1 until a material declares it. */
  index: number;
  /** The `bvec` lanes past the first, which `PROPERTY_HINT_FLAGS` gives an `int`. */
  flags: number;
  value: Variant;
  defaultValue: Variant;
}

/** Godot's `InstanceUniforms` (`instance_uniforms.cpp`): one node's values of its `instance` uniforms. */
export class InstanceUniforms {
  private readonly items = new Map<string, Item>();
  private ownLocation = -1;

  constructor(private readonly storage: GlobalShaderUniforms = globalShaderUniforms()) {}

  /** The first slot of the instance, which a draw writes as `instance_uniforms_ofs`, or -1 with none. */
  get location(): number {
    return this.ownLocation;
  }

  materialsStart(): void {
    for (const item of this.items.values()) item.index = -1;
  }

  /** The `instance` uniforms of one material: the first material to declare a name wins. */
  materialsAppend(uniforms: Iterable<UniformNode>): void {
    for (const uniform of uniforms) {
      if (uniform.scope !== 'instance') continue;
      const item = this.items.get(uniform.name);
      if (!item) this.items.set(uniform.name, declaredItem(uniform, undefined));
      else if (item.index === -1) this.items.set(uniform.name, declaredItem(uniform, item.value));
    }
  }

  /** Allocates the instance's slots and writes each value. True when the location is new. */
  materialsFinish(): boolean {
    if (![...this.items.values()].some(isDeclared)) {
      const wasAllocated = this.ownLocation >= 0;
      this.free();
      return wasAllocated;
    }
    const isNew = this.ownLocation < 0;
    if (isNew) this.ownLocation = this.storage.allocate(MAX_INSTANCE_UNIFORM_INDICES);
    for (const item of this.items.values()) if (isDeclared(item)) this.write(item);
    return isNew;
  }

  /** The node's value of `name`. A name no material declares keeps it for a later material. */
  set(name: string, value: Variant): void {
    if (value.type === 'OBJECT') return;
    const item = this.items.get(name);
    if (!item) {
      this.items.set(name, { index: -1, flags: 0, value, defaultValue: NIL });
      return;
    }
    item.value = value;
    if (isDeclared(item)) this.write(item);
  }

  /** The value a node's NIL resets `name` to: the uniform's default, or NIL for an unknown name. */
  defaultOf(name: string): Variant {
    return this.items.get(name)?.defaultValue ?? NIL;
  }

  free(): void {
    if (this.ownLocation >= 0) this.storage.free(this.ownLocation);
    this.ownLocation = -1;
    for (const item of this.items.values()) item.index = -1;
  }

  /** `Object3D.copy` copies `userData` through JSON, so a clone holds no slots. */
  toJSON(): undefined {
    return undefined;
  }

  /** `global_shader_parameters_instance_update` (`material_storage.cpp:1862-1919`). */
  private write({ index, value, flags }: Item): void {
    if (this.ownLocation < 0) return;
    const type = datatypeOf(value, flags);
    if (!type) return;
    const slot = this.ownLocation + index;
    // Instances always use linear colour in this renderer (`material_storage.cpp:1918`).
    const lanes = valueLanes(type, 0, value, true);
    const isFloat = shapeOf(type)!.scalar === 'float';
    const words = this.storage.words;
    lanes.forEach((lane, at) => (words[slot * TEXEL_WORDS + at] = isFloat ? floatBits(lane) : lane >>> 0));
    this.storage.markDirty(slot, 1);
  }
}

const INSTANCE_UNIFORMS_KEY = 'godotInstanceUniforms';

/** The `userData` that gives each draw of an object the slots of `uniforms`, or none for null. */
export const instanceUniformsUserData = (uniforms: InstanceUniforms | null) =>
  uniforms ? { [INSTANCE_UNIFORMS_KEY]: uniforms } : {};

/** Gives each draw of `object` the slots of `uniforms`, or none: `set_instance_shader_uniforms_offset`. */
export function setInstanceUniforms(object: THREE.Object3D, uniforms: InstanceUniforms | null): void {
  if (uniforms) object.userData[INSTANCE_UNIFORMS_KEY] = uniforms;
  else delete object.userData[INSTANCE_UNIFORMS_KEY];
}

/** Gives `object` the slots of `source` at each draw, for a draw that stands in for its source's. */
export function followInstanceUniforms(object: THREE.Object3D, source: THREE.Object3D): void {
  Object.defineProperty(object.userData, INSTANCE_UNIFORMS_KEY, {
    get: () => instanceUniformsOf(source),
    set: () => {},
    enumerable: true,
  });
}

export function instanceUniformsOf(object: THREE.Object3D): InstanceUniforms | null {
  const uniforms: unknown = object.userData[INSTANCE_UNIFORMS_KEY];
  return uniforms instanceof InstanceUniforms ? uniforms : null;
}

/** The first slot of `object`'s instance uniforms, or -1 for an object with none. */
export const instanceUniformsLocationOf = (object: THREE.Object3D): number =>
  instanceUniformsOf(object)?.location ?? -1;

const isDeclared = (item: Item) => item.index >= 0;

/** `_init_param` (`instance_uniforms.cpp:160-185`): a value set before keeps, else the default. */
function declaredItem(uniform: UniformNode, value: Variant | undefined): Item {
  const type = propertyType(uniform);
  const fallback = uniform.defaultValue ? constantVariant(uniform, uniform.defaultValue) : defaultValue(type);
  return {
    index: uniform.instanceIndex!,
    flags: BOOL_FLAGS[uniform.type] ?? 0,
    value: value && value.type !== 'NIL' ? value : fallback,
    defaultValue: fallback,
  };
}

/** A `bvec`'s flags, from the hint string of `uniform_to_property_info` (`shader_language.cpp:4880`). */
const BOOL_FLAGS: Readonly<Record<string, number>> = { bvec2: 1, bvec3: 2, bvec4: 3 };

const isHintColor = ({ hint }: UniformNode) =>
  hint === 'source_color' || hint === 'color_conversion_disabled';

/** `uniform_to_property_info`'s type for a scalar or vector (`shader_language.cpp:4865`). */
function propertyType(uniform: UniformNode): VariantTypeName {
  const { scalar, lanes } = shapeOf(uniform.type)!;
  if (lanes === 1) return scalar === 'bool' ? 'BOOL' : scalar === 'float' ? 'FLOAT' : 'INT';
  if (scalar === 'bool') return 'INT';
  if (scalar !== 'float') return `VECTOR${lanes}I` as VariantTypeName;
  if (lanes > 2 && isHintColor(uniform)) return 'COLOR';
  return `VECTOR${lanes}` as VariantTypeName;
}

/** `constant_value_to_variant` (`shader_language.cpp:4255`) of a scalar or vector. */
function constantVariant(uniform: UniformNode, lanes: readonly Scalar[]): Variant {
  const numbers = lanes.map(Number);
  const type = propertyType(uniform);
  if (type === 'BOOL') return variant('BOOL', numbers[0] !== 0);
  if (type === 'FLOAT') return variant('FLOAT', numbers[0]!);
  if (type === 'INT' && shapeOf(uniform.type)!.scalar === 'bool')
    return variant('INT', BigInt(numbers.reduce((mask, lane, at) => mask | ((lane & 1) << at), 0)));
  if (type === 'INT') return variant('INT', BigInt(numbers[0]!));
  if (type === 'COLOR') return structOf('COLOR', numbers.length === 3 ? [...numbers, 1] : numbers);
  return structOf(type as Parameters<typeof structOf>[0], numbers);
}

/** The datatype of a value (`material_storage.cpp:1873-1909`): its own type, not the uniform's. */
const DATATYPE_OF_VALUE: Partial<Record<VariantTypeName, ValueType>> = {
  BOOL: 'bool',
  INT: 'int',
  FLOAT: 'float',
  VECTOR2: 'vec2',
  VECTOR2I: 'ivec2',
  RECT2: 'vec4',
  RECT2I: 'ivec4',
  VECTOR3: 'vec3',
  VECTOR3I: 'ivec3',
  VECTOR4: 'vec4',
  VECTOR4I: 'ivec4',
  PLANE: 'vec4',
  QUATERNION: 'vec4',
  COLOR: 'vec4',
};

/** An `int` with flags is a `bvec`. Godot writes no value of a type outside the table. */
function datatypeOf(value: Variant, flags: number): ValueType | undefined {
  if (value.type === 'INT' && flags > 0) return `bvec${flags + 1}`;
  return DATATYPE_OF_VALUE[value.type];
}

const FLOAT_BITS = new Float32Array(1);
const UINT_BITS = new Uint32Array(FLOAT_BITS.buffer);

function floatBits(lane: number): number {
  FLOAT_BITS[0] = lane;
  return UINT_BITS[0]!;
}
