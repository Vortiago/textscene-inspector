import type * as THREE from 'three';
import { fitSceneDirectionalShadows } from './directional/fitSceneDirectionalShadows.js';
import { sceneLights, type SceneLight } from './directional/lightLists.js';
import { fitScenePositionalShadows } from './positional/fitScenePositionalShadows.js';
import type { ViewportShadowAtlas } from './positional/viewportShadowAtlas.js';

/**
 * Fits each declared shadow of `scene` to the camera and the atlas of the viewport about to render.
 * @perFrame
 */
export function fitGodotShadows(
  scene: THREE.Scene,
  camera: THREE.Camera,
  atlas: ViewportShadowAtlas,
  tickMsec: number,
  lights: readonly SceneLight[] = sceneLights(scene, camera),
  tighterCasterCulling?: boolean
): void {
  fitSceneDirectionalShadows(scene, camera, lights, tighterCasterCulling);
  fitScenePositionalShadows(lights, camera, atlas, tickMsec, tighterCasterCulling);
}
