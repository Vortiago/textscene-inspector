import * as THREE from 'three';
import type { DrawnScene } from '../../shaders/spatial/drawnScene.js';
import type { DebugDrawRules } from './debugDrawRules.js';

const NO_SUNS: DrawnScene['directionalLights'] = [];
const WHITE = new THREE.Color(1, 1, 1);

/**
 * Leaves what the scene holds, such as `holdsDecals`, so a view draws with the programs of the Disabled one.
 * @perFrame
 */
export function emptyScene(scene: DrawnScene, lists: DebugDrawRules['sceneLists']): void {
  if (lists === 'whole') return;
  scene.decals = undefined;
  if (lists === 'unlit') lightByWhiteAmbient(scene);
}

/**
 * `render_scene_data_rd.cpp:157-163`, `render_forward_clustered.cpp:748`
 * @perFrame
 */
function lightByWhiteAmbient(scene: DrawnScene): void {
  scene.directionalLights = NO_SUNS;
  scene.directionalShadowAtlas = undefined;
  scene.positionalLights = undefined;
  scene.positionalShadowAtlas = undefined;
  scene.areaLightTextures = undefined;
  scene.lightProjectorAtlas = undefined;
  scene.reflectionProbes = undefined;
  scene.lightmaps = undefined;
  scene.screenSpaceEffects = undefined;
  scene.sky = undefined;
  scene.fog = undefined;
  scene.hasEnvironment = true;
  scene.ambientLight = WHITE;
}
