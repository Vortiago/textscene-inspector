import type * as THREE from 'three';

// Restores the target even when `draw` throws, or the next frame draws into a pass's target.
/** @perFrame */
export function drawOffscreen<T, A>(renderer: THREE.WebGLRenderer, draw: (arg: A) => T, arg?: A): T {
  const target = renderer.getRenderTarget();
  const layer = renderer.getActiveCubeFace();
  const mipmapLevel = renderer.getActiveMipmapLevel();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  try {
    return draw(arg as A);
  } finally {
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target, layer, mipmapLevel);
  }
}
