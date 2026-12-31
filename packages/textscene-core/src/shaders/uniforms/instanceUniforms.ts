import { MATERIAL_STORAGE_DATATYPE_OF_VALUE } from '../../godot/rendering/materialStorage.js';
import { SHADER_LANGUAGE_BVEC_FLAGS } from '../../godot/rendering/shaderLanguage.js';
import { defaultValue } from '../../godot/variant/value/defaultValue.js';
import { structOf } from '../../godot/variant/value/mathLayout.js';
import { variant, type Variant, type VariantTypeName } from '../../godot/variant/value/variant.js';
import type { Scalar, UniformNode, ValueType } from '../language/shaderTree.js';
import { shapeOf } from '../language/types.js';
import { defaultGlobalShaderUniforms, type GlobalShaderUniforms } from './globalShaderUniforms.js';
import {
  MAX_INSTANCE_UNIFORM_INDICES,
  type InstanceColourRule,
} from '../../godot/rendering/globalShaderBuffer.js';
import { valueLanes } from './uniformLanes.js';
import { warn } from '@textscene/utils/logger';
import type { InstanceSlots } from './instanceSlots.js';

/** One `instance` uniform of an instance's materials: `InstanceUniforms::Item` (`instance_uniforms.h`). */
interface Item {
  /** The uniform's `instance_index`, or -1 until a material declares it. */
  index: number;
  /** The property type the declaring material gives the uniform. */
  type?: VariantTypeName;
  /** The `bvec` lanes past the first, which `PROPERTY_HINT_FLAGS` gives an `int`. */
  flags: number;
  /** The declaring material's default, independent of a node's override. */
  defaultValue?: Variant;
  value: Variant;
}

const RENDERING_DEVICE_COLOURS: InstanceColourRule = { linearisesInstanceColours: true };

/** Godot's `InstanceUniforms` (`instance_uniforms.cpp`): one node's values of its `instance` uniforms. */
export class InstanceUniforms implements InstanceSlots {
  private readonly items = new Map<string, Item>();
  /** Written only by `warnOfDifference`. It outlives `clear`, which each rebuild of a node calls. */
  private readonly printed = new Set<string>();
  private ownLocation = -1;
  version = 0;

  constructor(
    private readonly storage: GlobalShaderUniforms = defaultGlobalShaderUniforms(),
    private readonly colourRule = RENDERING_DEVICE_COLOURS
  ) {}

  /** The first slot of the instance, which a draw writes as `instance_uniforms_ofs`, or -1 with none. */
  get location(): number {
    this.storage.updateDirty();
    return this.ownLocation;
  }

  /** `InstanceUniforms::get_default` after applying pending materials in surface order. */
  defaultOf(name: string): Variant | undefined {
    this.storage.updateDirty();
    const item = this.items.get(name);
    return item && isDeclared(item) ? item.defaultValue : undefined;
  }

  materialsStart(): void {
    for (const item of this.items.values()) item.index = -1;
  }

  /** The `instance` uniforms of one material: the first material to declare a name wins. */
  materialsAppend(uniforms: Iterable<UniformNode>): void {
    for (const uniform of uniforms) {
      if (uniform.scope !== 'instance') continue;
      const item = this.items.get(uniform.name);
      if (item && isDeclared(item)) this.warnOfDifference(item, uniform);
      else this.items.set(uniform.name, declaredItem(uniform, item?.value));
    }
  }

  // instance_uniforms.cpp:61-66
  /** Once per message, where Godot prints it at each material change. */
  private warnOfDifference(item: Item, uniform: UniformNode): void {
    const difference = differenceOf(item, uniform);
    if (!difference) return;
    const message = `More than one material in instance export the same instance shader uniform '${uniform.name}', but they do it with different ${difference}. Only the first one (in order) will display correctly.`;
    if (this.printed.has(message)) return;
    this.printed.add(message);
    warn(`[material] ${message}`);
  }

  /** Allocates the instance's slots and writes each value. */
  materialsFinish(): void {
    if (![...this.items.values()].some(isDeclared)) {
      this.free();
      return;
    }
    if (this.ownLocation < 0) this.ownLocation = this.storage.allocate(MAX_INSTANCE_UNIFORM_INDICES);
    for (const item of this.items.values()) if (isDeclared(item)) this.write(item);
  }

  /** The node's value of `name`. A name no material declares keeps it for a later material. */
  set(name: string, value: Variant): void {
    if (value.type === 'OBJECT') return;
    const item = this.items.get(name);
    if (!item) {
      this.items.set(name, { index: -1, flags: 0, value });
      return;
    }
    item.value = value;
    if (isDeclared(item)) this.write(item);
  }

  /** Forgets every value and default, and keeps the slots. */
  clear(): void {
    this.items.clear();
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

  /** `global_shader_parameters_instance_update` (`material_storage.cpp:1862-1922`). */
  private write({ index, value, flags }: Item): void {
    if (this.ownLocation < 0) return;
    const type = datatypeOf(value, flags);
    if (!type) return;
    const slot = this.ownLocation + index;
    // renderer_rd/storage_rd/material_storage.cpp:1920, drivers/gles3/storage/material_storage.cpp:2131
    const lanes = valueLanes(type, 0, value, this.colourRule.linearisesInstanceColours);
    const { scalar } = shapeOf(type)!;
    if (this.storage.write(slot, scalar, lanes)) this.version++;
  }
}

const isDeclared = (item: Item) => item.index >= 0;

/** What `uniform` declares otherwise than `item`'s material, or null. The index hides the type. */
function differenceOf(item: Item, uniform: UniformNode): 'indices' | 'data types' | null {
  if (item.index !== uniform.instanceIndex) return 'indices';
  return item.type === propertyType(uniform) ? null : 'data types';
}

/** @canonical The Variant default of an instance uniform declaration */
export function instanceUniformDefault(uniform: UniformNode): Variant {
  return uniform.defaultValue
    ? constantVariant(uniform, uniform.defaultValue)
    : defaultValue(propertyType(uniform));
}

/** `_init_param` (`instance_uniforms.cpp:160-185`): a value set before keeps, else the default. */
function declaredItem(uniform: UniformNode, value: Variant | undefined): Item {
  const fallback = instanceUniformDefault(uniform);
  return {
    index: uniform.instanceIndex!,
    type: propertyType(uniform),
    flags: SHADER_LANGUAGE_BVEC_FLAGS[uniform.type] ?? 0,
    defaultValue: fallback,
    value: value && value.type !== 'NIL' ? value : fallback,
  };
}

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

const DATATYPE_OF_VALUE: Partial<Record<VariantTypeName, ValueType>> = MATERIAL_STORAGE_DATATYPE_OF_VALUE;

/** An `int` with flags is a `bvec`. Godot writes no value of a type outside the table. */
function datatypeOf(value: Variant, flags: number): ValueType | undefined {
  if (value.type === 'INT' && flags > 0) return `bvec${flags + 1}`;
  return DATATYPE_OF_VALUE[value.type];
}
