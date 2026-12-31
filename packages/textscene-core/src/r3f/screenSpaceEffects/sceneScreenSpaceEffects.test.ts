import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { drawWithDebugSurfaces } from '../../shaders/pipeline/debugSurfaces';
import type { OpaqueSentinel } from '../../shaders/pipeline/opaqueSentinel';
import {
  SSAO_ENVIRONMENT_DEFAULTS,
  SSAO_PROJECT_DEFAULTS,
} from '../../godot/rendering/environment/screenSpaceAmbientOcclusion';
import { SSS_PROJECT_DEFAULTS } from '../../godot/rendering/environment/subsurfaceScattering';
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
  lastFrame: { isSsrHalfSize: true, draw: {} as LastFrameDraw },
  drawsDepthPrepass: true,
  scattering: null,
};

/** A render of one world buffer at `settings`, begun but not yet at its opaque list. */
function begunRender(settings: ScreenSpaceSettings) {
  const target = new THREE.WebGLRenderTarget(4, 4);
  const renderer = {} as unknown as THREE.WebGLRenderer;
  const effects = new SceneScreenSpaceEffects(
    renderer,
    () => settings,
    () => {}
  );
  const camera = new THREE.PerspectiveCamera();
  effects.begin(target);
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
  it("shows no effect after the opaque list, as Godot's alpha pass reads none", () => {
    const { renderer, effects, camera } = begunRender(SETTINGS);
    screenSpaceState[SCREEN_SPACE_STATE.showsReflection] = 1;
    screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion] = 1;
    screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight] = 1;

    reach(effects.lastSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsReflection]).toBe(0);
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(0);
    expect(screenSpaceState[SCREEN_SPACE_STATE.showsIndirectLight]).toBe(0);
  });

  it('draws its last sentinel after every other surface of the opaque list', () => {
    const { effects } = begunRender(SETTINGS);

    expect(effects.lastSentinel.renderOrder).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("folds Godot's black default in, drawing nothing, where the project turns the depth prepass off", () => {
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
    const { renderer, effects, camera } = begunRender(settings);

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(1);
    expect(Array.from(occlusionFold)).toEqual([0.25, 0.5, 0]);
  });

  it('traces no reflection where the project turns the depth prepass off, as Godot draws none', () => {
    // Godot's trace reads the prepass's normal and roughness (`render_forward_clustered.cpp:1609-1610`).
    const { renderer, effects, camera } = begunRender({ ...SETTINGS, drawsDepthPrepass: false });

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsReflection]).toBe(0);
  });

  it('folds no occlusion in while its depth module still loads, so no frame goes black', () => {
    const settings = {
      ...SETTINGS,
      reflection: null,
      occlusion: { ssao: SSAO, project: SSAO_PROJECT_DEFAULTS, draw: {} as OcclusionDraw },
      depth: null,
    };
    const { renderer, effects, camera } = begunRender(settings);

    reach(effects.firstSentinel, renderer, camera);

    expect(screenSpaceState[SCREEN_SPACE_STATE.showsOcclusion]).toBe(0);
  });

  describe('the normals of the prepass', () => {
    const writesNormals = () => screenSpaceState[SCREEN_SPACE_STATE.writesNormals];

    it('are written from the start of a render that traces a reflection', () => {
      begunRender(SETTINGS);
      expect(writesNormals()).toBe(1);
    });

    it('are not written for scattering alone (render_forward_clustered.cpp:1893-1909)', () => {
      begunRender({ ...SETTINGS, reflection: null, scattering: SSS_PROJECT_DEFAULTS });
      expect(writesNormals()).toBe(0);
    });

    it('go back to what the outer render writes at the end of a nested one', () => {
      begunRender(SETTINGS);
      const inner = begunRender({ ...SETTINGS, reflection: null });
      inner.effects.end();
      expect(writesNormals()).toBe(1);
    });
  });

  it('draws none in a debug mode that draws every surface in the alpha pass', () => {
    drawWithDebugSurfaces(
      'overdraw',
      () => {
        const { renderer, effects, camera } = begunRender(SETTINGS);
        reach(effects.firstSentinel, renderer, camera);
      },
      undefined
    );
    expect([...screenSpaceState]).toEqual([...screenSpaceState].fill(0));
  });
});
