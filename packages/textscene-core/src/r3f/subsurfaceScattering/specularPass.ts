import * as THREE from 'three';
import { drawSurface, visibleSurfaces, type Surface } from '../../shaders/pipeline/opaqueSurfaces';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState.js';
import { separateSpecularDrawOf } from '../../shaders/pipeline/separateSpecularDraws.js';
import { scatteringStrengthOf } from './scatteringMaterial.js';

/** The opaque surfaces whose material writes a strength, or whose shader draws a separate specular. */
function isScatteringSurface(material: THREE.Material): boolean {
  const { visible, colorWrite, transparent } = material;
  if (!visible || !colorWrite || transparent) return false;
  return scatteringStrengthOf(material) !== null || separateSpecularDrawOf(material) !== null;
}

/** The scattering surfaces `camera` sees of `scene`. */
export const scatteringSurfaces = (scene: THREE.Scene, camera: THREE.Camera): Surface[] =>
  visibleSurfaces(scene, camera, isScatteringSurface);

/** Scratch for the clear colour, overwritten by the next pass. */
const clearColour = new THREE.Color();

/** `target`'s depth holds the frame's. A pixel no surface covers keeps no light and a strength of 0. */
export function drawSpecularPass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surfaces: readonly Surface[],
  target: THREE.WebGLRenderTarget
): void {
  renderer.setRenderTarget(target);
  clearColourOnly(renderer);
  screenSpaceState[SCREEN_SPACE_STATE.drawsSpecular] = 1;
  try {
    for (const surface of surfaces) drawSpecular(renderer, scene, camera, surface);
  } finally {
    screenSpaceState[SCREEN_SPACE_STATE.drawsSpecular] = 0;
    screenSpaceState[SCREEN_SPACE_STATE.scatteringStrength] = 0;
  }
}

function clearColourOnly(renderer: THREE.WebGLRenderer): void {
  renderer.getClearColor(clearColour);
  const clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.state.buffers.color.setMask(true);
  renderer.clear(true, false, false);
  renderer.setClearColor(clearColour, clearAlpha);
}

/** A surface over the frame's depth, which its own program drew there, so an equal depth passes. */
function drawSpecular(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surface: Surface
): void {
  const translated = separateSpecularDrawOf(surface.material);
  if (translated) return drawSurface(renderer, scene, camera, surface, translated.material);
  const { material } = surface;
  const { depthFunc, depthWrite, depthTest } = material;
  screenSpaceState[SCREEN_SPACE_STATE.scatteringStrength] = scatteringStrengthOf(material)!;
  Object.assign(material, { depthFunc: THREE.LessEqualDepth, depthWrite: false, depthTest: true });
  try {
    drawSurface(renderer, scene, camera, surface, material);
  } finally {
    Object.assign(material, { depthFunc, depthWrite, depthTest });
  }
}
