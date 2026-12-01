import type * as THREE from 'three';

// Restores the target even when `draw` throws: a renderer left on a pass's target draws the next frame into it.
export function drawOffscreen<T>(renderer: THREE.WebGLRenderer, draw: () => T): T {
  const target = renderer.getRenderTarget();
  const layer = renderer.getActiveCubeFace();
  const mipmapLevel = renderer.getActiveMipmapLevel();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  try {
    return draw();
  } finally {
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target, layer, mipmapLevel);
  }
}
