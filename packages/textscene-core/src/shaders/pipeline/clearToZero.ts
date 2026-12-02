import * as THREE from 'three';

/** Scratch for the clear colour, overwritten by the next clear. */
const clearColour = new THREE.Color();

/** Clears the colour to transparent black and the depth, then puts the renderer's clear colour back. */
export function clearToZero(renderer: THREE.WebGLRenderer): void {
  renderer.getClearColor(clearColour);
  const clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  // A clear obeys the write masks, which the opaque sentinel's draw leaves off.
  renderer.state.buffers.depth.setMask(true);
  renderer.state.buffers.color.setMask(true);
  renderer.clear(true, true, false);
  renderer.setClearColor(clearColour, clearAlpha);
}
