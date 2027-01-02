import type * as THREE from 'three';
import { installShadowPass } from '../shaders/shadows/shadowPass.js';
import { setShadowPassHooks, type ShadowPassHooks } from '../shaders/shadows/shadowPassHooks.js';
import {
  countPositionalShadows,
  countShadowAtlas,
  countShadowRecords,
  countShadowDraws,
  withFrameStep,
} from './frameProfile/frameProfile.js';
import { canvasShaderTime } from './shaderTime/canvasShaderTime.js';
import { isLiveTarget, liveTargetDrawCount } from './liveTargets.js';
import { multiMeshRowsOf } from './materials/multiMeshRows.js';
import { ALL_VISUAL_LAYERS } from '../godot/scene/visualLayers.js';
import { cameraCullMask, visualLayersOf } from './visualLayers.js';
import { renderUnderWay } from './viewportRender/worldRender.js';
import { surfaceLightCullMask } from './surfaceLight/surfaceLight.js';
import { CLASSIC_ATLAS_DEPTHS, repeatedDepth } from './positionalShadow/atlasDepthMaterials.js';

/** The previewer times the pass in its frame profile. */
const PREVIEWER_HOOKS: ShadowPassHooks = {
  frame: (renderer) => canvasShaderTime(renderer).frame,
  layers: visualLayersOf,
  cullMask: surfaceLightCullMask,
  cameraMask: cameraCullMask,
  // renderer_scene_cull.cpp:3709
  /** @perFrame */
  cameraVisibleLayers: (camera) =>
    renderUnderWay()?.probeCapture ? ALL_VISUAL_LAYERS : cameraCullMask(camera),
  instanceRows: multiMeshRowsOf,
  targetDraws: (texture) => (isLiveTarget(texture) ? liveTargetDrawCount(texture) : undefined),
  runStep: withFrameStep,
  countDraws: countShadowDraws,
  countMaps: countPositionalShadows,
  countAtlas: countShadowAtlas,
  countRecords: countShadowRecords,
  /** @perFrame */
  depthMaterial: (kind) => CLASSIC_ATLAS_DEPTHS[kind],
  repeatedDepth,
};

/** Wraps `renderer`'s shadow pass, with the previewer's hooks. */
export function installPreviewerShadowPass(renderer: THREE.WebGLRenderer): void {
  setShadowPassHooks(PREVIEWER_HOOKS);
  installShadowPass(renderer, 'listed');
}
