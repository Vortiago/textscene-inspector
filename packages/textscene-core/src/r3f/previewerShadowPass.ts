import type * as THREE from 'three';
import { installShadowPass } from '../shaders/shadows/shadowPass.js';
import { setShadowPassHooks, type ShadowPassHooks } from '../shaders/shadows/shadowPassHooks.js';
import { countShadowDraws, withFrameStep } from './frameProfile/frameProfile.js';
import { CLASSIC_ATLAS_DEPTHS } from './positionalShadow/atlasDepthMaterials.js';

/** The previewer times the pass in its frame profile. */
const PREVIEWER_HOOKS: ShadowPassHooks = {
  runStep: withFrameStep,
  countDraws: countShadowDraws,
  /** @perFrame */
  depthMaterial: (kind) => CLASSIC_ATLAS_DEPTHS[kind],
};

/** Wraps `renderer`'s shadow pass, with the previewer's hooks. */
export function installPreviewerShadowPass(renderer: THREE.WebGLRenderer): void {
  setShadowPassHooks(PREVIEWER_HOOKS);
  installShadowPass(renderer);
}
