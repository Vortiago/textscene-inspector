import type { Texture } from 'three';
import {
  isTextureParameterType,
  type GlobalShaderParameterType,
} from '../../godot/rendering/globalShaderBuffer.js';
import { NIL, type Variant } from '../../godot/variant/value/variant.js';
import { TEXEL_WORDS } from '../template/rowStore.js';
import { globalSlotCount, globalSlots } from './globalParameterSlots.js';
import { laneBits } from './uniformNodes.js';

/** A global's value: a Variant, or a texture, null for none, when its type is a sampler. */
export type GlobalParameterValue = Variant | Texture | null;

/** `GlobalShaderUniforms::Variable` (`material_storage.h:132-141`). */
interface Variable {
  readonly type: GlobalShaderParameterType;
  value: GlobalParameterValue;
  /** NIL while no override is set. */
  override: GlobalParameterValue;
  /** The first slot, or -1 for a texture. */
  readonly bufferIndex: number;
}

/** The slots the parameters write, which `GlobalShaderUniforms` holds. */
export interface ParameterBuffer {
  readonly words: Uint32Array;
  allocate(elements: number): number;
  free(index: number): void;
  markDirty(index: number, elements: number): void;
}

const isVariant = (value: GlobalParameterValue): value is Variant =>
  value !== null && (value as Partial<Texture>).isTexture !== true;

const isNil = (value: GlobalParameterValue) => isVariant(value) && value.type === 'NIL';

/** A sampler reads no texture from a Variant, as an invalid RID binds none. */
const asTexture = (value: GlobalParameterValue): Texture | null => (isVariant(value) ? null : value);

/** Godot's global shader parameters (`material_storage.cpp:1609-1726`), each in the buffer or a texture. */
export class GlobalParameters {
  /** Written by `add`, `set`, `setOverride` and `remove`. */
  private readonly variables = new Map<string, Variable>();
  /** Written by `onTextureChange` and its remover: the readers of each texture global. */
  private readonly textureReaders = new Map<string, Set<() => void>>();

  constructor(private readonly buffer: ParameterBuffer) {}

  /** `global_shader_parameter_add`: a name already added keeps its first type and slots. */
  add(name: string, type: GlobalShaderParameterType, value: GlobalParameterValue): void {
    if (this.variables.has(name)) return;
    const bufferIndex = isTextureParameterType(type) ? -1 : this.buffer.allocate(globalSlotCount(type));
    const variable: Variable = { type, value, override: NIL, bufferIndex };
    this.variables.set(name, variable);
    this.store(variable);
  }

  /** `global_shader_parameter_set`: an override in force stays what the shaders read. */
  set(name: string, value: GlobalParameterValue): void {
    const variable = this.variables.get(name);
    if (!variable) return;
    variable.value = value;
    if (isNil(variable.override)) this.store(variable);
    if (variable.bufferIndex < 0) this.textureChanged(name);
  }

  /** `global_shader_parameter_set_override`: NIL clears it, and a name the project lacks is ignored. */
  setOverride(name: string, value: GlobalParameterValue): void {
    const variable = this.variables.get(name);
    if (!variable) return;
    variable.override = value;
    this.store(variable);
    if (variable.bufferIndex < 0) this.textureChanged(name);
  }

  /** `global_shader_parameter_remove`: frees its slots, and a texture's readers bind none. */
  remove(name: string): void {
    const variable = this.variables.get(name);
    if (!variable) return;
    this.variables.delete(name);
    if (variable.bufferIndex >= 0) this.buffer.free(variable.bufferIndex);
    else this.textureChanged(name);
  }

  /** The first slot a material writes for `name` (`material_storage.cpp:760-768`): 0 for a name not added. */
  indexOf(name: string): number {
    return this.variables.get(name)?.bufferIndex ?? 0;
  }

  /** The texture a sampler of `name` reads (`material_storage.cpp:895-925`): the override's, else the value's. */
  textureOf(name: string): Texture | null {
    const variable = this.variables.get(name);
    if (!variable) return null;
    return asTexture(variable.override) ?? asTexture(variable.value);
  }

  /** Calls `changed` each time the texture of `name` changes, until the returned function stops it. */
  onTextureChange(name: string, changed: () => void): () => void {
    let readers = this.textureReaders.get(name);
    if (!readers) this.textureReaders.set(name, (readers = new Set()));
    readers.add(changed);
    return () => readers.delete(changed);
  }

  private store({ type, value, override, bufferIndex }: Variable): void {
    if (bufferIndex < 0) return;
    const stored = isNil(override) ? value : override;
    if (!isVariant(stored)) return;
    const { scalar, lanes } = globalSlots(type, stored);
    const start = bufferIndex * TEXEL_WORDS;
    lanes.forEach((lane, at) => (this.buffer.words[start + at] = laneBits(scalar, lane)));
    this.buffer.markDirty(bufferIndex, globalSlotCount(type));
  }

  private textureChanged(name: string): void {
    this.textureReaders.get(name)?.forEach((changed) => changed());
  }
}
