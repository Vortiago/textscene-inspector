import type * as THREE from 'three';
import { drawPrepass } from '../../shaders/pipeline/depthPrepass.js';
import { clearColourToZero } from '../../shaders/pipeline/clearToZero.js';
import { visibleSurfaces, type Surface } from '../../shaders/pipeline/opaqueSurfaces';
import { separateSpecularDrawOf } from '../../shaders/pipeline/separateSpecularDraws.js';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';

/** The opaque surfaces whose material draws a separate specular. */
function isScatteringSurface(material: THREE.Material): boolean {
  const { visible, colorWrite, transparent } = material;
  return visible && colorWrite && !transparent && separateSpecularDrawOf(material) !== null;
}

/** The scattering surfaces `camera` sees of `scene`. */
export const scatteringSurfaces = (scene: THREE.Scene, camera: THREE.Camera): Surface[] =>
  visibleSurfaces(scene, camera, isScatteringSurface);

/** `target`'s depth holds the frame's. A pixel no surface covers keeps no light and a strength of 0. */
export function drawSpecularPass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surfaces: readonly Surface[],
  target: THREE.WebGLRenderTarget
): void {
  renderer.setRenderTarget(target);
  clearColourToZero(renderer);
  screenSpaceState[SCREEN_SPACE_STATE.drawsSpecular] = 1;
  try {
    for (let index = 0; index < surfaces.length; index++) {
      const surface = surfaces[index]!;
      drawPrepass(renderer, scene, camera, surface, separateSpecularDrawOf(surface.material)!);
    }
  } finally {
    screenSpaceState[SCREEN_SPACE_STATE.drawsSpecular] = 0;
    screenSpaceState[SCREEN_SPACE_STATE.scatteringStrength] = 0;
  }
}
