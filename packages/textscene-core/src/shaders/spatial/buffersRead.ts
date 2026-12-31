import type * as THREE from 'three';
import { BACK_BUFFER_HINTS, type BackBufferHint } from '../language/shaderTree.js';
import { visibleSurfaces } from '../pipeline/opaqueSurfaces.js';
import type { DepthVertex } from '../material/baseMaterialShader.js';
import { DepthRegions } from './depthRegions.js';
import { bothSamplers, PLAIN_SAMPLERS, type BufferSamplers } from './storedSampler.js';

/** The buffers a material or a frame reads, and the sampler of each buffer's anisotropic reads. */
interface MaterialRead {
  readonly hints: ReadonlySet<BackBufferHint>;
  readonly samplers: BufferSamplers;
  depthVertex?: DepthVertex;
}

export interface BuffersRead extends Pick<MaterialRead, 'hints' | 'samplers'> {
  readonly depthRegions: readonly THREE.Box2[] | null;
}

/** A material owns its entry from compilation to disposal. */
// eslint-disable-next-line no-restricted-syntax -- `setBuffersRead` writes it, so no read builds a value and perObject does not fit.
const buffersReadBy = new WeakMap<THREE.Material, MaterialRead>();

/** Written only by `setBuffersRead`: the entries of `buffersReadBy`, so a second dispose lowers nothing. */
let readerCount = 0;

/** Records the back buffers `material`'s shader reads: Godot's `uses_screen_texture` and its kin. */
export function setBuffersRead(material: THREE.Material, read: MaterialRead): void {
  if (read.hints.size === 0 || buffersReadBy.has(material)) return;
  buffersReadBy.set(material, read);
  readerCount++;
  material.addEventListener('dispose', function forget() {
    material.removeEventListener('dispose', forget);
    if (buffersReadBy.delete(material)) readerCount--;
  });
}

export function setDepthVertex(material: THREE.Material, vertex: DepthVertex): void {
  const read = buffersReadBy.get(material);
  if (read) read.depthVertex = vertex;
}

const NONE_READ: BuffersRead = { hints: new Set(), samplers: PLAIN_SAMPLERS, depthRegions: null };

/** What `buffersRead` collects into: the hints of the walk in progress, and each buffer's sampler. */
export interface ReadScratch extends BuffersRead {
  readonly hints: Set<BackBufferHint>;
  readonly samplers: { -readonly [hint in BackBufferHint]: BufferSamplers[hint] };
  readonly depth: DepthRegions;
}

export const readScratch = (): ReadScratch => ({
  hints: new Set(),
  samplers: { ...PLAIN_SAMPLERS },
  depth: new DepthRegions(),
  get depthRegions() {
    return this.depth.regions;
  },
});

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
export function buffersRead(
  scene: THREE.Scene,
  camera: THREE.Camera,
  scratch: ReadScratch,
  target?: THREE.WebGLRenderTarget | null
): BuffersRead {
  // No reader alive skips the walk of the scene, so a frame with no reader pays nothing.
  if (readerCount === 0) return NONE_READ;
  scratch.hints.clear();
  scratch.depth.reset();
  Object.assign(scratch.samplers, PLAIN_SAMPLERS);
  const surfaces = visibleSurfaces(scene, camera, readsBackBuffer);
  for (let index = 0; index < surfaces.length; index++) {
    const surface = surfaces[index]!;
    const read = buffersReadBy.get(surface.material)!;
    if (read.hints.has('hint_depth_texture')) {
      scratch.depth.add(surface.object, read.depthVertex, camera, target);
    }
    read.hints.forEach(addHint, scratch.hints);
    addSamplers(scratch.samplers, read.samplers);
  }
  return scratch;
}

const HINTS = [...BACK_BUFFER_HINTS];

/** @perFrame */
function addSamplers(into: ReadScratch['samplers'], samplers: BufferSamplers): void {
  for (let index = 0; index < HINTS.length; index++) {
    const hint = HINTS[index]!;
    into[hint] = bothSamplers(into[hint], samplers[hint]);
  }
}
