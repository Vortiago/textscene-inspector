import type * as THREE from 'three';
import { installShadowPass } from '../shaders/shadows/shadowPass.js';
import { setShadowPassHooks, type ShadowPassHooks } from '../shaders/shadows/shadowPassHooks.js';
import { countShadowDraws, withFrameStep } from './frameProfile/frameProfile.js';
import { writeSunShadowUniforms } from './directionalShadow/sunShadowUniforms.js';
import { writeFramebufferRows } from './shadowFilter/framebufferRows.js';
import { CLASSIC_ATLAS_DEPTHS } from './positionalShadow/atlasDepthMaterials.js';

/** The previewer times the pass in its frame profile, and feeds three's own lit programs after it. */
const PREVIEWER_HOOKS: ShadowPassHooks = {
  runStep: withFrameStep,
  countDraws: countShadowDraws,
  /** @perFrame */
  afterPass(renderer, lights, camera) {
    writeSunShadowUniforms(lights);
    writeFramebufferRows(renderer, camera);
  },
  /** @perFrame */
  depthMaterial: (kind) => CLASSIC_ATLAS_DEPTHS[kind],
};

/** Wraps `renderer`'s shadow pass, with the previewer's hooks. */
export function installPreviewerShadowPass(renderer: THREE.WebGLRenderer): void {
  setShadowPassHooks(PREVIEWER_HOOKS);
  installShadowPass(renderer);
}
