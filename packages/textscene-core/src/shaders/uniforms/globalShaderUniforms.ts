import * as THREE from 'three';
import { DEFAULT_GLOBAL_SHADER_BUFFER_SIZE } from '../../godot/rendering/globalShaderBuffer.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';

/** `BUFFER_DIRTY_REGION_SIZE` (`material_storage.h:153`): one row of the texture. */
const DIRTY_REGION_SLOTS = ROW_TEXELS;

const REGION_WORDS = DIRTY_REGION_SLOTS * TEXEL_WORDS;

/** An instance whose materials changed, which allocates and writes its slots when updated. */
export interface InstanceUpdate {
  update(): void;
}

/** `ShaderLanguage::MAX_INSTANCE_UNIFORM_INDICES` (`shader_language.h:348`): the slots of one instance. */
export const MAX_INSTANCE_UNIFORM_INDICES = 16;

/** Godot's `GlobalShaderUniforms` (`material_storage.cpp:1357-1607`): the `vec4` slots every shader reads. */
export class GlobalShaderUniforms {
  /** The slots' words, which the texture uploads. Written only through `markDirty`'s callers. */
  readonly words: Uint32Array;
  readonly texture: THREE.DataTexture;
  /** `buffer_usage`: the slots each allocation at its first slot holds, 0 for a free slot. */
  private readonly usage: Uint32Array;
  /** The dirty regions since the last upload. Cleared by `beforeUpload`. */
  private readonly dirtyRegions = new Set<number>();
  /** Set when a renderer no longer holds the texture, so the next upload writes every region. */
  private isUploadWhole = true;
  /** `_item_update_list`: written by `queueUpdate` and `dequeue`, emptied by `updateDirty`. */
  private readonly updateList = new Set<InstanceUpdate>();

  constructor(readonly bufferSize = DEFAULT_GLOBAL_SHADER_BUFFER_SIZE) {
    // Whole rows: a size such as gl_compatibility's 16 slots fills part of the last row only.
    const rows = Math.ceil(bufferSize / ROW_TEXELS);
    this.words = new Uint32Array(rows * ROW_TEXELS * TEXEL_WORDS);
    this.usage = new Uint32Array(bufferSize);
    this.texture = new THREE.DataTexture(
      this.words,
      ROW_TEXELS,
      rows,
      THREE.RGBAIntegerFormat,
      THREE.UnsignedIntType
    );
    this.texture.internalFormat = 'RGBA32UI';
    this.texture.needsUpdate = true;
    this.texture.addEventListener('dispose', () => (this.isUploadWhole = true));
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

  /** `_global_shader_uniform_mark_buffer_dirty`: the regions the next upload writes. */
  markDirty(index: number, elements: number): void {
    const last = Math.floor((index + elements - 1) / DIRTY_REGION_SLOTS);
    for (let region = Math.floor(index / DIRTY_REGION_SLOTS); region <= last; region++)
      this.dirtyRegions.add(region);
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

  /** `_update_global_shader_uniforms`: the texture with the dirty regions to upload. */
  uploaded(): THREE.DataTexture {
    this.updateDirty();
    if (this.dirtyRegions.size === 0 && !this.isUploadWhole) return this.texture;
    const regions = 1 + Math.floor(this.bufferSize / DIRTY_REGION_SLOTS);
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

  private firstTakenIn(start: number, end: number): number | undefined {
    for (let index = start; index < end; index++) if (this.usage[index] !== 0) return index;
    return undefined;
  }
}

/** Written only by `globalShaderUniforms`: Godot's one buffer, replaced for a project of another size. */
let storage: GlobalShaderUniforms | undefined;

/** The one buffer that every instance and global uniform shares, of `bufferSize` slots. */
export function globalShaderUniforms(bufferSize = storage?.bufferSize ?? DEFAULT_GLOBAL_SHADER_BUFFER_SIZE) {
  if (storage?.bufferSize === bufferSize) return storage;
  storage?.texture.dispose();
  storage = new GlobalShaderUniforms(bufferSize);
  return storage;
}

/** Frees the texture of whichever buffer is current, so a replaced buffer leaves no texture held. */
export const GLOBAL_SHADER_UNIFORMS_RELEASE = { dispose: () => storage?.texture.dispose() };
