import * as THREE from 'three';
import {
  BUFFER_DIRTY_REGION_SIZE,
  DEFAULT_GLOBAL_SHADER_BUFFER_SIZE,
} from '../../godot/rendering/globalShaderBuffer.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';

const REGION_WORDS = BUFFER_DIRTY_REGION_SIZE * TEXEL_WORDS;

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

  /** `_global_shader_uniform_mark_buffer_dirty`: the regions each renderer's next upload writes. */
  markDirty(index: number, elements: number): void {
    const last = Math.floor((index + elements - 1) / BUFFER_DIRTY_REGION_SIZE);
    for (let region = Math.floor(index / BUFFER_DIRTY_REGION_SIZE); region <= last; region++)
      for (const device of this.deviceBuffers) device.dirtyRegions.add(region);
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

/** One renderer's texture of the buffer and the regions that renderer has yet to upload. */
class DeviceBuffer {
  readonly texture: THREE.DataTexture;
  /** Written by `GlobalShaderUniforms.markDirty`, cleared by `uploaded`. */
  readonly dirtyRegions = new Set<number>();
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

  uploaded(): THREE.DataTexture {
    if (this.dirtyRegions.size === 0 && !this.isUploadWhole) return this.texture;
    const regions = 1 + Math.floor(this.bufferSize / BUFFER_DIRTY_REGION_SIZE);
    // A quarter of the regions dirty uploads the whole buffer (`material_storage.cpp:1925`).
    const isWhole = this.isUploadWhole || Math.floor(regions / this.dirtyRegions.size) <= 4;
    this.texture.clearUpdateRanges();
    if (!isWhole)
      for (const region of this.dirtyRegions)
        this.texture.addUpdateRange(region * REGION_WORDS, REGION_WORDS);
    this.dirtyRegions.clear();
    this.isUploadWhole = false;
    this.texture.needsUpdate = true;
    return this.texture;
  }
}

/** Written only by `globalShaderUniforms`: one buffer per project size, as each project is its own Godot. */
const storages = new Map<number, GlobalShaderUniforms>();

/** Written only by `bindGlobalShaderUniforms`: the buffer of the project each WebGL context draws. */
// eslint-disable-next-line no-restricted-syntax -- a binding a shader slot writes, not a value built from its key
const contextStorages = new WeakMap<WebGL2RenderingContext, GlobalShaderUniforms>();

/** The buffer of `bufferSize` slots that every instance and global uniform of a project shares. */
export function globalShaderUniforms(bufferSize = DEFAULT_GLOBAL_SHADER_BUFFER_SIZE): GlobalShaderUniforms {
  let storage = storages.get(bufferSize);
  if (!storage) storages.set(bufferSize, (storage = new GlobalShaderUniforms(bufferSize)));
  return storage;
}

/** Makes `storage` the buffer each draw on `context` reads, as Godot gives each device its buffer. */
export function bindGlobalShaderUniforms(
  context: WebGL2RenderingContext,
  storage: GlobalShaderUniforms
): void {
  contextStorages.set(context, storage);
}

/** The buffer the draws on `context` read: its project's, or the default size before any is bound. */
export const globalShaderUniformsOf = (context: WebGL2RenderingContext): GlobalShaderUniforms =>
  contextStorages.get(context) ?? globalShaderUniforms();

/** Frees the textures of every buffer, so no buffer leaves a texture held. */
export const GLOBAL_SHADER_UNIFORMS_RELEASE = {
  dispose: () => storages.forEach((storage) => storage.dispose()),
};
