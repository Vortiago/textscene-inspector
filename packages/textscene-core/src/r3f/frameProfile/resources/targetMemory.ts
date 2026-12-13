import type * as THREE from 'three';
import { depthStorage } from '../../offscreen/targetStorage.js';
import { colourFormat, storageBytes } from './targetFormat.js';

export interface AttachmentSize {
  readonly format: string;
  readonly bytes: number | null;
}

export interface TargetSize {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly layers: number;
  readonly samples: number;
  readonly colours: readonly AttachmentSize[];
  readonly depth: AttachmentSize | null;
  readonly bytes: number | null;
}

export interface TargetMemory {
  readonly targets: readonly TargetSize[];
  /** Counts a texture shared by two targets once. Null if any attachment has an unknown size. */
  readonly targetBytes: number | null;
}

/** Each cube face and array layer has the same mip chain. A volume's depth halves at each mip. */
function colourTexels(texture: THREE.Texture, width: number, height: number, layers: number): number {
  const volume = (texture as THREE.Data3DTexture).isData3DTexture;
  const levels = texture.generateMipmaps
    ? 1 + Math.floor(Math.log2(Math.max(width, height, volume ? layers : 1)))
    : Math.max(1, texture.mipmaps?.length ?? 0);
  let count = 0;
  for (let level = 0; level < levels; level++) {
    count += width * height * layers;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    if (volume) layers = Math.max(1, layers >> 1);
  }
  return count;
}

function addBytes(total: number | null, extra: number | null): number | null {
  return total === null || extra === null ? null : total + extra;
}

interface StorageOptions {
  readonly norm16?: boolean;
  readonly rendersToTexture?: (target: THREE.WebGLRenderTarget) => boolean;
}

/** A snapshot of logical attachment storage, excluding driver padding and compression. */
export function targetMemory(
  live: Iterable<THREE.WebGLRenderTarget>,
  maxSamples: number,
  { norm16, rendersToTexture }: StorageOptions = {}
): TargetMemory {
  const targets: TargetSize[] = [];
  const counted = new Set<THREE.Texture>();
  let targetBytes: number | null = 0;
  for (const target of live) {
    const { width, height } = target;
    const cube = (target as THREE.WebGLCubeRenderTarget).isWebGLCubeRenderTarget;
    const layers = cube ? 6 : target.depth;
    const samples = cube ? 0 : Math.min(maxSamples, target.samples);
    const direct = samples > 0 && rendersToTexture?.(target);
    const extra = direct ? 0 : width * height * samples;
    let bytes: number | null = 0;
    function attachment(texture: THREE.Texture | null, format: string, texels: number): AttachmentSize {
      const size = storageBytes(format, texels + extra);
      bytes = addBytes(bytes, size);
      // Only the resolved texture can be shared. Each target owns its multisample buffer.
      const shared = texture && counted.has(texture);
      targetBytes = addBytes(targetBytes, shared ? storageBytes(format, extra) : size);
      if (texture) counted.add(texture);
      return { format, bytes: size };
    }
    const colours = target.textures.map((texture) =>
      attachment(texture, colourFormat(texture, norm16), colourTexels(texture, width, height, layers))
    );
    // Direct rendering uses either one depth texture or one multisample depth renderbuffer.
    const depthLayers = cube ? 6 : direct && !target.depthTexture ? samples : 1;
    const depth = target.depthBuffer
      ? attachment(target.depthTexture, depthStorage(target), width * height * depthLayers)
      : null;
    const name = target.texture.name || `Target ${target.texture.id}`;
    targets.push({ name, width, height, layers, samples, colours, depth, bytes });
  }
  targets.sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
  return { targets, targetBytes };
}
