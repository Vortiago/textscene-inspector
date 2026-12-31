import * as THREE from 'three';
import {
  BUFFER_DIRTY_REGION_SIZE,
  DEFAULT_GLOBAL_SHADER_BUFFER_SIZE,
  globalBufferKey,
  isTextureParameterType,
  type GlobalBufferSettings,
} from '../../godot/rendering/globalShaderBuffer.js';
import type { ScalarKind } from '../language/types.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';
import { GlobalParameters } from './globalParameters.js';
import { laneBits } from './uniformNodes.js';

/** An instance whose materials changed, which allocates and writes its slots when updated. */
export interface InstanceUpdate {
  update(): void;
}

/** Godot's `GlobalShaderUniforms` (`material_storage.cpp:1357-1607`): the `vec4` slots every shader reads. */
export class GlobalShaderUniforms {
  /** The slots' words, which each renderer's texture uploads. Written only through `markDirty`'s callers. */
  readonly words: Uint32Array;
  /** `buffer_usage`: the slots each allocation at its first slot holds, 0 for a free slot. */
  private readonly usage: Uint32Array;
  /** Each renderer's copy, as Godot gives each RenderingDevice its own buffer. Written by `uploaded`. */
  private devices = new WeakMap<object, DeviceBuffer>();
  /** Every copy `devices` holds, so `markDirty` and `dispose` reach them all. */
  private readonly deviceBuffers = new Set<DeviceBuffer>();
  /** `_item_update_list`: written by `queueUpdate` and `dequeue`, emptied by `updateDirty`. */
  private readonly updateList = new Set<InstanceUpdate>();
  /** The named globals of the buffer, which a `global uniform` reads. */
  readonly parameters = new GlobalParameters(this);

  /** Written by `globalShaderUniformsFor`, and on the default buffer by a package user. */
  linearisesInstanceColours = true;

  constructor(readonly bufferSize = DEFAULT_GLOBAL_SHADER_BUFFER_SIZE) {
    // Whole rows: a size such as gl_compatibility's 16 slots fills part of the last row only.
    const rows = Math.ceil(bufferSize / ROW_TEXELS);
    this.words = new Uint32Array(rows * ROW_TEXELS * TEXEL_WORDS);
    this.usage = new Uint32Array(bufferSize);
  }

  /** `_global_shader_uniform_allocate`: the first run of `elements` free slots, or -1 with none. */
  allocate(elements: number): number {
    let index = 0;
    while (index + elements <= this.bufferSize) {
      const held = this.usage[index]!;
      if (held !== 0) {
        index += held;
        continue;
      }
      const taken = this.firstTakenIn(index + 1, index + elements);
      if (taken === undefined) {
        this.usage[index] = elements;
        return index;
      }
      index = taken + this.usage[taken]!;
    }
    return -1;
  }

  free(index: number): void {
    this.usage[index] = 0;
  }

  /** Writes the words the GPU reads, so a replayed material only dirties slots whose bits changed. */
  write(index: number, scalar: ScalarKind, lanes: readonly number[]): boolean {
    const start = index * TEXEL_WORDS;
    let first = lanes.length;
    let last = -1;
    for (let at = 0; at < lanes.length; at++) {
      const bits = laneBits(scalar, lanes[at]!);
      if (this.words[start + at] === bits) continue;
      this.words[start + at] = bits;
      if (last < 0) first = at;
      last = at;
    }
    if (last < 0) return false;
    const offset = Math.floor(first / TEXEL_WORDS);
    this.markDirty(index + offset, Math.floor(last / TEXEL_WORDS) - offset + 1);
    return true;
  }

  /** `_global_shader_uniform_mark_buffer_dirty`: the slots each renderer's next upload writes. */
  markDirty(index: number, elements: number): void {
    const end = index + elements;
    while (index < end) {
      const region = Math.floor(index / BUFFER_DIRTY_REGION_SIZE);
      const past = Math.min(end, (region + 1) * BUFFER_DIRTY_REGION_SIZE);
      for (const device of this.deviceBuffers) device.markDirty(region, index, past);
      index = past;
    }
  }

  /** `_item_queue_update`: an instance already queued keeps its place. */
  queueUpdate(instance: InstanceUpdate): void {
    this.updateList.add(instance);
  }

  dequeue(instance: InstanceUpdate): void {
    this.updateList.delete(instance);
  }

  /** `update_dirty_items`, newest first as `SelfList::add` prepends (`self_list.h:45`). */
  updateDirty(): void {
    if (this.updateList.size === 0) return;
    const newestFirst = [...this.updateList].reverse();
    this.updateList.clear();
    for (const instance of newestFirst) instance.update();
  }

  /** `_update_global_shader_uniforms` for `renderer`: its texture, with the regions it has yet to upload. */
  uploaded(renderer: object): THREE.DataTexture {
    this.updateDirty();
    let device = this.devices.get(renderer);
    if (!device) {
      device = new DeviceBuffer(this.words, this.bufferSize);
      this.devices.set(renderer, device);
      this.deviceBuffers.add(device);
    }
    return device.uploaded();
  }

  /** Forgets every renderer too, so a closed preview's texture neither stays held nor takes dirty regions. */
  dispose(): void {
    for (const device of this.deviceBuffers) device.texture.dispose();
    this.deviceBuffers.clear();
    this.devices = new WeakMap();
  }

  private firstTakenIn(start: number, end: number): number | undefined {
    for (let index = start; index < end; index++) if (this.usage[index] !== 0) return index;
    return undefined;
  }
}

/** The slots from the first through the last change in a dirty region, ending just before `past`. */
interface DirtySpan {
  first: number;
  past: number;
}

/** One renderer's texture of the buffer and the regions that renderer has yet to upload. */
class DeviceBuffer {
  readonly texture: THREE.DataTexture;
  /** Each region reuses one span. A zero end means the span is absent from `dirty`. */
  private readonly spans: DirtySpan[] = [];
  private readonly dirty: DirtySpan[] = [];
  /** Set while the renderer holds no copy, so its next upload writes every region. */
  private isUploadWhole = true;

  constructor(
    words: Uint32Array,
    private readonly bufferSize: number
  ) {
    const rows = words.length / (ROW_TEXELS * TEXEL_WORDS);
    this.texture = new THREE.DataTexture(
      words,
      ROW_TEXELS,
      rows,
      THREE.RGBAIntegerFormat,
      THREE.UnsignedIntType
    );
    this.texture.internalFormat = 'RGBA32UI';
    this.texture.addEventListener('dispose', () => (this.isUploadWhole = true));
  }

  /** Coalesce changes in either order, keeping the same upper bound on calls as a whole region. */
  markDirty(region: number, first: number, past: number): void {
    if (this.isUploadWhole) return;
    const span = (this.spans[region] ??= { first, past: 0 });
    if (span.past === 0) {
      this.dirty.push(span);
      span.first = first;
      span.past = past;
    } else {
      span.first = Math.min(span.first, first);
      span.past = Math.max(span.past, past);
    }
  }

  uploaded(): THREE.DataTexture {
    if (this.dirty.length === 0 && !this.isUploadWhole) return this.texture;
    const regions = 1 + Math.floor(this.bufferSize / BUFFER_DIRTY_REGION_SIZE);
    // Keep Godot's whole-buffer threshold (material_storage.cpp:1925). One row always costs one call.
    const isWhole =
      this.isUploadWhole || (this.dirty.length > 1 && Math.floor(regions / this.dirty.length) <= 4);
    this.texture.clearUpdateRanges();
    for (const span of this.dirty) {
      if (!isWhole)
        this.texture.addUpdateRange(span.first * TEXEL_WORDS, (span.past - span.first) * TEXEL_WORDS);
      span.past = 0;
    }
    this.dirty.length = 0;
    this.isUploadWhole = false;
    this.texture.needsUpdate = true;
    return this.texture;
  }
}

/** A context's buffer and the settings it last took. */
interface ContextStorage {
  readonly storage: GlobalShaderUniforms;
  settings: GlobalBufferSettings;
}

/** Written only by `globalShaderUniformsFor`: each WebGL context's buffer, as Godot gives each device one. */
// eslint-disable-next-line no-restricted-syntax -- remade when the project's settings change, not built once per key
const contextStorages = new WeakMap<WebGL2RenderingContext, ContextStorage>();

/** Written by `globalShaderUniformsFor`, cleared by the release: the bound buffers it frees. */
const releasedStorages = new Set<GlobalShaderUniforms>();

/** Written only by `defaultGlobalShaderUniforms`. */
let defaultStorage: GlobalShaderUniforms | null = null;

/** The buffer a context reads until a project binds one, where a package user's draws allocate. */
export function defaultGlobalShaderUniforms(): GlobalShaderUniforms {
  return (defaultStorage ??= new GlobalShaderUniforms(DEFAULT_GLOBAL_SHADER_BUFFER_SIZE));
}

/** The buffer that every instance and global uniform drawn on `context` shares, made from `settings`. */
export function globalShaderUniformsFor(
  context: WebGL2RenderingContext,
  settings: GlobalBufferSettings
): GlobalShaderUniforms {
  let held = contextStorages.get(context);
  if (held?.storage.bufferSize !== settings.bufferSize) {
    if (held) retire(held.storage);
    held = { storage: projectStorage(settings), settings };
    contextStorages.set(context, held);
  } else if (!isSameSettings(held.settings, settings)) {
    applyGlobals(held.storage.parameters, held.settings.globals, settings.globals);
    held.settings = settings;
  }
  held.storage.linearisesInstanceColours = settings.linearisesInstanceColours;
  releasedStorages.add(held.storage);
  return held.storage;
}

/** Each caller's hook builds its own settings object, so equal values apply nothing again. */
const isSameSettings = (a: GlobalBufferSettings, b: GlobalBufferSettings) =>
  a === b || globalBufferKey(a) === globalBufferKey(b);

/** A sampler global starts with no texture: its file loads apart (`material_storage.cpp:1817-1822`). */
function projectStorage({ bufferSize, globals }: GlobalBufferSettings): GlobalShaderUniforms {
  const storage = new GlobalShaderUniforms(bufferSize);
  for (const { name, type, value } of globals)
    storage.parameters.add(name, type, isTextureParameterType(type) ? null : value);
  return storage;
}

/** The editor's add, set and remove (`shader_globals_editor.cpp:81`, `:403`, `:422`), so no slot moves. */
function applyGlobals(
  parameters: GlobalParameters,
  before: GlobalBufferSettings['globals'],
  after: GlobalBufferSettings['globals']
): void {
  const typeAfter = new Map(after.map(({ name, type }) => [name, type]));
  for (const { name, type } of before) if (typeAfter.get(name) !== type) parameters.remove(name);
  for (const { name, type, value } of after) {
    if (isTextureParameterType(type)) parameters.add(name, type, null);
    else {
      parameters.add(name, type, value);
      parameters.set(name, value);
    }
  }
}

function retire(storage: GlobalShaderUniforms): void {
  releasedStorages.delete(storage);
  storage.dispose();
}

/** The buffer the draws on `context` read: its project's, or the default one before a project binds one. */
export const globalShaderUniformsOf = (context: WebGL2RenderingContext): GlobalShaderUniforms =>
  contextStorages.get(context)?.storage ?? defaultGlobalShaderUniforms();

/** Frees the textures of every buffer and forgets the bound ones, as each canvas unmounts. */
export const GLOBAL_SHADER_UNIFORMS_RELEASE = {
  dispose: () => {
    releasedStorages.forEach((storage) => storage.dispose());
    releasedStorages.clear();
    defaultStorage?.dispose();
  },
};
