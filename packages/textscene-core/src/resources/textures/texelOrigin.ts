import type * as THREE from 'three';
import type { JobTrace } from '../../workers/jobTrace.js';

// Each copy has its own upload identity. The shared origin retains neither pixels nor a recording.
let bindings: WeakMap<object, { origin: object }> | undefined;

/** @perFrame */
export function texelBinding(key: object): { origin: object } | undefined {
  return bindings?.get(key);
}

export function texelOrigin(buffer: ArrayBufferLike): object | undefined {
  return texelBinding(buffer)?.origin;
}

/** A proxy can advance without a repack. The placement identifies the pixels actually copied. */
export function markAtlasPlacement(placement: unknown, source: THREE.Texture): void {
  if (!bindings || !placement || typeof placement !== 'object') return;
  const buffer = texelBuffer(source);
  const binding = buffer && bindings.get(buffer);
  if (binding) bindings.set(placement, binding);
}

/**
 * @canonical The backing buffer of the texels a texture shows
 * @perFrame
 */
export function texelBuffer(texture: THREE.Texture): ArrayBufferLike | undefined {
  const pixels = (texture.image as { data?: unknown } | null)?.data;
  return ArrayBuffer.isView(pixels) ? pixels.buffer : undefined;
}

/** Identify the result before it enters the cache, even if no recording holder is still waiting. */
export function applyTexture(trace: JobTrace, wrap: () => THREE.Texture): THREE.Texture {
  const texture = trace.apply(wrap);
  markTexels(texture, trace.origin);
  return texture;
}

/** @canonical Track a single source across CPU copies of its base and mip levels */
export function markTexels(texture: THREE.Texture, origin: object): void {
  const buffer = texelBuffer(texture);
  if (!buffer) return;
  bindings ??= new WeakMap();
  const binding = { origin };
  bindings.set(buffer, binding);
  for (const level of texture.mipmaps) {
    const data = (level as { data?: unknown }).data;
    if (ArrayBuffer.isView(data)) bindings.set(data.buffer, binding);
  }
}

export function inheritTexelOrigin(texture: THREE.Texture, source: ArrayBufferView): void {
  const origin = texelOrigin(source.buffer);
  if (origin) markTexels(texture, origin);
}
