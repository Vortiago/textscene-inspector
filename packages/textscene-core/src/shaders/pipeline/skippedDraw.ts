import type * as THREE from 'three';

/** Written only by `skipDraw`, and put back by `restoreSkippedDraw`, which three calls next. */
let skipped: THREE.BufferGeometry | null = null;
let skippedCount = Infinity;

/** Written only by `passOverSkippedDraws`: each renderer whose draws pass over the skipped geometry. */
const passingRenderers = new WeakSet<THREE.WebGLRenderer>();

/**
 * Makes `renderer`'s next draw of `geometry` no draw at all, until `restoreSkippedDraw`.
 * @perFrame
 */
export function skipDraw(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry): void {
  passOverSkippedDraws(renderer);
  // The empty range tells a draw hook installed over the pass-over that the draw draws nothing.
  skipped = geometry;
  skippedCount = geometry.drawRange.count;
  geometry.drawRange.count = 0;
}

/**
 * Gives the skipped geometry its range back. A geometry that a clone or an overlay shares draws again.
 * @perFrame
 */
export function restoreSkippedDraw(): void {
  if (!skipped) return;
  skipped.drawRange.count = skippedCount;
  skipped = null;
}

/**
 * three sets a program and binds attributes for an empty range too (r187 `WebGLRenderer.js:1252-1258`).
 * @notPerFrame a renderer installs the pass-over once
 */
function passOverSkippedDraws(renderer: THREE.WebGLRenderer): void {
  if (passingRenderers.has(renderer)) return;
  passingRenderers.add(renderer);
  const draw = renderer.renderBufferDirect.bind(renderer);
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    if (geometry !== skipped) draw(camera, scene, geometry, material, object, group);
  };
}
