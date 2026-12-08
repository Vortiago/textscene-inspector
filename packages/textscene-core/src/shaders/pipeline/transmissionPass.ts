import type * as THREE from 'three';

/**
 * Whether `renderer` draws into three's transmission target (r187 `WebGLRenderer.js:2029`).
 * @perFrame
 */
export function drawsTransmissionPass(renderer: THREE.WebGLRenderer): boolean {
  const target = renderer.getRenderTarget();
  return (
    target !== null &&
    target.resolveDepthBuffer === false &&
    target.texture.generateMipmaps &&
    target.samples >= 4
  );
}
