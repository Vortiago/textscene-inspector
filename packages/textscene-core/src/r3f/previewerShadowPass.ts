import type * as THREE from 'three';
import { installShadowPass } from '../shaders/shadows/shadowPass.js';
import { setShadowPassHooks, type ShadowPassHooks } from '../shaders/shadows/shadowPassHooks.js';
import {
  countPositionalShadows,
  countShadowAtlas,
  countShadowDraws,
  withFrameStep,
} from './frameProfile/frameProfile.js';
import { canvasShaderTime } from './shaderTime/canvasShaderTime.js';
import { isLiveTarget, liveTargetDrawCount } from './liveTargets.js';
import { multiMeshRowsOf } from './materials/multiMeshRows.js';
import { cameraCullMask, visualLayersOf } from './visualLayers.js';
import { surfaceLightCullMask } from './surfaceLight/surfaceLight.js';
import { CLASSIC_ATLAS_DEPTHS } from './positionalShadow/atlasDepthMaterials.js';

/** The previewer times the pass in its frame profile. */
const PREVIEWER_HOOKS: ShadowPassHooks = {
  frame: (renderer) => canvasShaderTime(renderer).frame,
  layers: visualLayersOf,
  cullMask: surfaceLightCullMask,
  cameraMask: cameraCullMask,
  instanceRows: multiMeshRowsOf,
  targetDraws: (texture) => (isLiveTarget(texture) ? liveTargetDrawCount(texture) : undefined),
  runStep: withFrameStep,
  countDraws: countShadowDraws,
  countMaps: countPositionalShadows,
  countAtlas: countShadowAtlas,
  /** @perFrame */
  depthMaterial: (kind) => CLASSIC_ATLAS_DEPTHS[kind],
};

/** Wraps `renderer`'s shadow pass, with the previewer's hooks. */
export function installPreviewerShadowPass(renderer: THREE.WebGLRenderer): void {
  setShadowPassHooks(PREVIEWER_HOOKS);
  installShadowPass(renderer, 'listed');
}
