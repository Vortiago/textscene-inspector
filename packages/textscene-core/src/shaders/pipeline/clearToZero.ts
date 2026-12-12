import * as THREE from 'three';

/** Scratch for the clear colour, overwritten by the next clear. */
const clearColour = new THREE.Color();

/** Clears the colour to transparent black and the depth, then puts the renderer's clear colour back. */
export function clearToZero(renderer: THREE.WebGLRenderer): void {
  // A clear obeys the write masks, which the opaque sentinel's draw leaves off.
  renderer.state.buffers.depth.setMask(true);
  clearAtZero(renderer, true);
}

/** Clears the colour to transparent black, then puts the renderer's clear colour back. */
export function clearColourToZero(renderer: THREE.WebGLRenderer): void {
  clearAtZero(renderer, false);
}

/** `depth` as three's `clear` takes it. */
function clearAtZero(renderer: THREE.WebGLRenderer, depth: boolean): void {
  renderer.getClearColor(clearColour);
  const clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.state.buffers.color.setMask(true);
  renderer.clear(true, depth, false);
  renderer.setClearColor(clearColour, clearAlpha);
}
