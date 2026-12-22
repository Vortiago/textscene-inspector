import type { Texture } from 'three';
import {
  isTextureParameterType,
  type GlobalShaderParameterType,
} from '../../godot/rendering/globalShaderBuffer.js';
import { NIL, type Variant } from '../../godot/variant/value/variant.js';
import type { ScalarKind } from '../language/types.js';
import { globalSlotCount, globalSlots } from './globalParameterSlots.js';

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
  version: number;
}

/** The slots the parameters write, which `GlobalShaderUniforms` holds. */
export interface ParameterBuffer {
  allocate(elements: number): number;
  free(index: number): void;
  write(index: number, scalar: ScalarKind, lanes: readonly number[]): boolean;
}

const isVariant = (value: GlobalParameterValue): value is Variant =>
  value !== null && (value as Partial<Texture>).isTexture !== true;

export const isNil = (value: GlobalParameterValue) => isVariant(value) && value.type === 'NIL';

/** A sampler reads no texture from a Variant, as an invalid RID binds none. */
const asTexture = (value: GlobalParameterValue): Texture | null => (isVariant(value) ? null : value);

/** Godot's global shader parameters (`material_storage.cpp:1609-1726`), each in the buffer or a texture. */
export class GlobalParameters {
  /** Written by `add`, `set`, `setOverride` and `remove`. */
  private readonly variables = new Map<string, Variable>();
  private revision = 0;
  /** Written by `onChange`, and pruned of each collected reader as `changed` runs. */
  private readonly readers = new Map<string, Set<WeakRef<() => void>>>();

  constructor(private readonly buffer: ParameterBuffer) {}

  /** `global_shader_parameter_add`: a name already added keeps its first type and slots. */
  add(name: string, type: GlobalShaderParameterType, value: GlobalParameterValue): void {
    if (this.variables.has(name)) return;
    const isTexture = isTextureParameterType(type);
    const bufferIndex = isTexture ? -1 : this.buffer.allocate(globalSlotCount(type));
    // A full buffer adds nothing, as Godot fails the add, so a reader reads slot 0, not slot -1.
    if (!isTexture && bufferIndex < 0) return;
    const variable: Variable = { type, value, override: NIL, bufferIndex, version: ++this.revision };
    this.variables.set(name, variable);
    this.store(variable);
    this.changed(name);
  }

  /** `global_shader_parameter_set`: an override in force stays what the shaders read. */
  set(name: string, value: GlobalParameterValue): void {
    const variable = this.variables.get(name);
    if (!variable || variable.value === value) return;
    variable.value = value;
    if (isNil(variable.override)) this.store(variable);
    if (variable.bufferIndex < 0) this.changed(name);
  }

  /** `global_shader_parameter_set_override`: NIL clears it, and a name the project lacks is ignored. */
  setOverride(name: string, value: GlobalParameterValue): void {
    const variable = this.variables.get(name);
    if (!variable) return;
    variable.override = value;
    this.store(variable);
    if (variable.bufferIndex < 0) this.changed(name);
  }

  /** `global_shader_parameter_remove`: frees its slots, and its readers read slot 0 or no texture. */
  remove(name: string): void {
    const variable = this.variables.get(name);
    if (!variable) return;
    this.variables.delete(name);
    if (variable.bufferIndex >= 0) this.buffer.free(variable.bufferIndex);
    this.changed(name);
  }

  /** The first slot a material writes for `name` (`material_storage.cpp:760-768`): 0 for a name not added. */
  indexOf(name: string): number {
    return this.variables.get(name)?.bufferIndex ?? 0;
  }

  /** The texture a sampler of `name` reads (`material_storage.cpp:895-925`): the override's first. */
  textureOf(name: string): Texture | null {
    const variable = this.variables.get(name);
    if (!variable) return null;
    return asTexture(variable.override) ?? asTexture(variable.value);
  }

  /** Calls `changed` on an add, remove or texture change of `name`, held weakly: its reader keeps it. */
  onChange(name: string, changed: () => void): void {
    let readers = this.readers.get(name);
    if (!readers) this.readers.set(name, (readers = new Set()));
    readers.add(new WeakRef(changed));
  }

  /** Removing and adding the same name can reuse its slot. */
  versionOf(name: string): number {
    return this.variables.get(name)?.version ?? 0;
  }

  private store(variable: Variable): void {
    const { type, value, override, bufferIndex } = variable;
    if (bufferIndex < 0) return;
    const stored = isNil(override) ? value : override;
    if (!isVariant(stored)) return;
    const { scalar, lanes } = globalSlots(type, stored);
    if (this.buffer.write(bufferIndex, scalar, lanes)) variable.version = ++this.revision;
  }

  private changed(name: string): void {
    const readers = this.readers.get(name);
    for (const reader of readers ?? []) {
      const changed = reader.deref();
      if (changed) changed();
      else readers!.delete(reader);
    }
  }
}
