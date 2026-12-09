import type * as THREE from 'three';
import type { BackBufferHint } from '../language/shaderTree.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';
import { bothSamplers, PLAIN_SAMPLERS, type BufferSamplers } from './storedSampler.js';

/** The buffers a material or a frame reads, and the sampler of each buffer's anisotropic reads. */
export interface BuffersRead {
  readonly hints: ReadonlySet<BackBufferHint>;
  readonly samplers: BufferSamplers;
}

/** Written only by `setBuffersRead`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setBuffersRead` writes it, so no read builds a value and perObject does not fit.
const buffersReadBy = new WeakMap<THREE.Material, BuffersRead>();

/** Written only by `setBuffersRead`: the entries of `buffersReadBy`, so a second dispose lowers nothing. */
let readerCount = 0;

/** Records the back buffers `material`'s shader reads: Godot's `uses_screen_texture` and its kin. */
export function setBuffersRead(material: THREE.Material, read: BuffersRead): void {
  if (read.hints.size === 0 || buffersReadBy.has(material)) return;
  buffersReadBy.set(material, read);
  readerCount++;
  material.addEventListener('dispose', function forget() {
    material.removeEventListener('dispose', forget);
    if (buffersReadBy.delete(material)) readerCount--;
  });
}

const NONE_READ: BuffersRead = { hints: new Set(), samplers: PLAIN_SAMPLERS };

/** What `buffersRead` collects into: the hints of the walk in progress, and each buffer's sampler. */
export interface ReadScratch {
  readonly hints: Set<BackBufferHint>;
  readonly samplers: { -readonly [hint in BackBufferHint]: BufferSamplers[hint] };
}

/** A scratch with no hint read. */
export const readScratch = (): ReadScratch => ({ hints: new Set(), samplers: { ...PLAIN_SAMPLERS } });

/** @perFrame */
function readsBackBuffer(material: THREE.Material): boolean {
  return buffersReadBy.has(material);
}

/** @perFrame */
function addHint(this: Set<BackBufferHint>, hint: BackBufferHint): void {
  this.add(hint);
}

/**
 * The buffers the surfaces `camera` sees read (`render_forward_clustered.cpp:1157-1165`), in `scratch`.
 * @perFrame
 */
export function buffersRead(scene: THREE.Scene, camera: THREE.Camera, scratch: ReadScratch): BuffersRead {
  // No reader alive skips the walk of the scene, so a frame with no reader pays nothing.
  if (readerCount === 0) return NONE_READ;
  scratch.hints.clear();
  Object.assign(scratch.samplers, PLAIN_SAMPLERS);
  const surfaces = visibleSurfaces(scene, camera, readsBackBuffer);
  for (let index = 0; index < surfaces.length; index++) {
    const read = buffersReadBy.get(surfaces[index]!.material)!;
    read.hints.forEach(addHint, scratch.hints);
    addSamplers(scratch.samplers, read.samplers);
  }
  return scratch;
}

/** @perFrame */
function addSamplers(into: ReadScratch['samplers'], samplers: BufferSamplers): void {
  into.hint_screen_texture = bothSamplers(into.hint_screen_texture, samplers.hint_screen_texture);
  into.hint_depth_texture = bothSamplers(into.hint_depth_texture, samplers.hint_depth_texture);
  into.hint_normal_roughness_texture = bothSamplers(
    into.hint_normal_roughness_texture,
    samplers.hint_normal_roughness_texture
  );
}
