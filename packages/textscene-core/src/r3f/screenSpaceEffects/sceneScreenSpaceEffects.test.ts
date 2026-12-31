import * as THREE from 'three';
import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import type { OpaqueSentinel } from '../../shaders/pipeline/opaqueSentinel';
import {
  SSAO_ENVIRONMENT_DEFAULTS,
  SSAO_PROJECT_DEFAULTS,
} from '../../godot/rendering/environment/screenSpaceAmbientOcclusion';
import { SceneScreenSpaceEffects, type ScreenSpaceSettings } from './sceneScreenSpaceEffects';
import { SCREEN_SPACE_STATE, screenSpaceState } from './screenSpaceState';
import { occlusionFold } from '../screenSpaceAmbientOcclusion/ssaoUniforms';
import type { OcclusionDraw } from '../screenSpaceAmbientOcclusion/occlusionDraw';
import type { ReflectionDraw } from '../screenSpaceReflection/reflectionDraw';
import type { LastFrameDraw } from './lastFrameDraw';

const SSAO = { ...SSAO_ENVIRONMENT_DEFAULTS, lightAffect: 0.25, aoChannelAffect: 0.5 };

const SETTINGS: ScreenSpaceSettings = {
  reflection: {
    ssr: { maxSteps: 64, fadeIn: 0.15, fadeOut: 2, depthTolerance: 0.2 },
    isHalfSize: true,
    draw: {} as ReflectionDraw,
  },
  occlusion: null,
  indirectLight: null,
  depth: null,
  lastFrame: {
    isSsrHalfSize: true,
    draw: {} as LastFrameDraw,
    revision: 0,
    work: null,
    quality: DEFAULT_QUALITY,
  },
  drawsDepthPrepass: true,
  scattering: null,
};

/** A render of one world buffer at `settings`, begun but not yet at its opaque list. */
async function begunRender(settings: ScreenSpaceSettings) {
  const target = new THREE.WebGLRenderTarget(4, 4);
  const { renderer } = await testRenderer();
  renderer.setRenderTarget(target);
  onTestFinished(() => target.dispose());
  const effects = new SceneScreenSpaceEffects(
    renderer,
    () => settings,
    () => {}
  );
  const camera = new THREE.PerspectiveCamera();
  effects.begin(target);
  onTestFinished(() => effects.dispose());
  return { renderer, effects, camera };
}

function reach(sentinel: OpaqueSentinel, renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
  const { mesh } = sentinel;
  mesh.onBeforeRender(renderer, new THREE.Scene(), camera, mesh.geometry, mesh.material, null!);
}

afterEach(() => {
  screenSpaceState.fill(0);
  occlusionFold.fill(0);
});

describe('SceneScreenSpaceEffects', () => {
  it("shows no effect after the opaque list, as Godot's alpha pass reads none", async () => {
    const { renderer, effects, camera } = await begunRender(SETTINGS);
    screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = 1;
    screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion] = 1;
    screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight] = 1;

    reach(effects.lastSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsReflection]).toBe(0);
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(0);
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight]).toBe(0);
  });

  it('draws its last sentinel after every other surface of the opaque list', async () => {
    const { effects } = await begunRender(SETTINGS);

    expect(effects.lastSentinel.renderOrder).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("folds Godot's black default in, drawing nothing, where the project turns the depth prepass off", async () => {
    // `render_forward_clustered.cpp:2081-2086`, `:3529-3530`.
    const settings = {
      reflection: null,
      // With the prepass off no occlusion draws, so its passes are never loaded.
      occlusion: { ssao: SSAO, project: SSAO_PROJECT_DEFAULTS, draw: {} as OcclusionDraw },
      indirectLight: null,
      depth: null,
      lastFrame: null,
      drawsDepthPrepass: false,
      scattering: null,
    };
    const { renderer, effects, camera } = await begunRender(settings);

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(1);
    expect(Array.from(occlusionFold)).toEqual([0.25, 0.5, 0]);
  });

  it('traces no reflection where the project turns the depth prepass off, as Godot draws none', async () => {
    // Godot's trace reads the prepass's normal and roughness (`render_forward_clustered.cpp:1609-1610`).
    const { renderer, effects, camera } = await begunRender({ ...SETTINGS, drawsDepthPrepass: false });

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsReflection]).toBe(0);
  });

  it('folds no occlusion in while its depth module still loads, so no frame goes black', async () => {
    const settings = {
      ...SETTINGS,
      reflection: null,
      occlusion: { ssao: SSAO, project: SSAO_PROJECT_DEFAULTS, draw: {} as OcclusionDraw },
      depth: null,
    };
    const { renderer, effects, camera } = await begunRender(settings);

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(0);
  });
});
