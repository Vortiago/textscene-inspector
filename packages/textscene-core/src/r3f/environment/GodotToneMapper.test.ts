import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { textureView } from '../../resources/textures/textureView';
import {
  COLOR_CORRECTION_SAMPLERS,
  GLOW_MAP_SAMPLER,
  GodotToneMapper,
  type ToneMapperOptions,
} from './GodotToneMapper';
import { glowParamsFor } from '../../resources/environment/godotGlow';
import { decodeEnvironment } from '../../resources/environment/decode';
import { createEnvironmentSettings } from '../../resources/environment/build';
import { ToneMapper } from '../../godot/rendering/environment/toneMapping.js';
import { DEFAULT_CLEAR_COLOR } from '../../godot/rendering/rendering';
import { DOF_PROJECT_DEFAULTS, PRACTICAL_DOF_DEFAULTS } from '../../godot/rendering/environment/depthOfField';
import type { PostProcess, PostProcessSettings } from '../../shaders/effects/postProcess.js';
import { createViewWork, type ViewWork } from '../../resources/viewWork';

function optionsWith(properties: Record<string, string>, overrides: Partial<ToneMapperOptions> = {}) {
  const settings = createEnvironmentSettings(
    decodeEnvironment({ glow_enabled: 'true', ...properties }),
    DEFAULT_CLEAR_COLOR
  );
  return {
    glow: glowParamsFor(settings),
    adjustments: null,
    colorCorrection: null,
    autoExposure: null,
    toneMapping: { mode: ToneMapper.FILMIC, white: 1 },
    exposure: 1,
    dof: null,
    transparentBackground: false,
    usesBicubicGlowUpscale: true,
    usesDebanding: false,
    usesFxaa: false,
    ...overrides,
  } satisfies ToneMapperOptions;
}

function srgbTexture(): THREE.Texture {
  const texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A chain that records the settings of each frame it draws. */
function recordingChain() {
  const frames: { settings: PostProcessSettings; timeStep: number }[] = [];
  const chain = {
    render: vi.fn((_gl, _frame, _target, settings: PostProcessSettings, timeStep: number) => {
      frames.push({ settings, timeStep });
    }),
    restartAdaptation: vi.fn(),
    dispose: vi.fn(),
  } as unknown as PostProcess;
  return { chain, frames };
}

const MAP = { glow_map: 'SubResource("Gradient_1")' };
const RENDERER = {} as THREE.WebGLRenderer;

describe('GLOW_MAP_SAMPLER', () => {
  it('samples the raw texels, clamped, without touching the shared texture', () => {
    const shared = srgbTexture();
    const view = textureView(shared, GLOW_MAP_SAMPLER);
    expect(view.colorSpace).toBe(THREE.NoColorSpace);
    expect(view.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(shared.colorSpace).toBe(THREE.SRGBColorSpace);
  });
});

describe('COLOR_CORRECTION_SAMPLERS', () => {
  it('reads the raw texels and the decoded ones through linear, clamped views', () => {
    const shared = srgbTexture();
    const raw = textureView(shared, COLOR_CORRECTION_SAMPLERS.raw);
    const decoding = textureView(shared, COLOR_CORRECTION_SAMPLERS.decoding);
    expect([raw.colorSpace, decoding.colorSpace]).toEqual([THREE.NoColorSpace, THREE.SRGBColorSpace]);
    expect([raw.minFilter, raw.wrapS]).toEqual([THREE.LinearFilter, THREE.ClampToEdgeWrapping]);
  });
});

/** A tone mapper of `chain` drawing with `options`. */
function toneMapperOf(
  chain: PostProcess,
  options: ToneMapperOptions,
  work: ViewWork | null
): GodotToneMapper {
  const toneMapper = new GodotToneMapper(chain, work);
  toneMapper.setOptions(options);
  return toneMapper;
}

/** The settings the chain draws one frame with, under `options` and the glow map `map`. */
function settingsOf(options: ToneMapperOptions, map: THREE.Texture | null = null): PostProcessSettings {
  const { chain, frames } = recordingChain();
  const toneMapper = toneMapperOf(chain, options, null);
  if (map) toneMapper.setGlowMap(map);
  toneMapper.render(RENDERER, new THREE.WebGLRenderTarget(4, 4), null, null);
  return frames[0]!.settings;
}

describe('GodotToneMapper settings', () => {
  it('scales the glow by the map only once the map arrives', () => {
    const options = optionsWith(MAP);
    expect(settingsOf(options).glow?.mapStrength).toBe(0);
    const map = srgbTexture();
    const glow = settingsOf(options, map).glow;
    expect([glow?.map, glow?.mapStrength]).toEqual([map, 0.8]);
  });

  it('keeps the glow map across an options change', () => {
    const { chain, frames } = recordingChain();
    const toneMapper = toneMapperOf(chain, optionsWith(MAP), null);
    const map = srgbTexture();
    toneMapper.setGlowMap(map);
    toneMapper.setOptions(optionsWith(MAP, { exposure: 2 }));
    toneMapper.render(RENDERER, new THREE.WebGLRenderTarget(4, 4), null, null);
    expect([frames[0]!.settings.glow?.map, frames[0]!.settings.exposure]).toEqual([map, 2]);
  });

  it('draws nothing before its first options (edge case)', () => {
    const { chain, frames } = recordingChain();
    new GodotToneMapper(chain, null).render(RENDERER, new THREE.WebGLRenderTarget(4, 4), null, null);
    expect(frames).toHaveLength(0);
  });

  it('runs no glow when the environment has none (edge case)', () => {
    expect(settingsOf(optionsWith({}, { glow: null })).glow).toBeUndefined();
  });

  it("carries the viewport's FXAA, debanding and transparent background", () => {
    const options = optionsWith({}, { usesFxaa: true, usesDebanding: true, transparentBackground: true });
    expect(settingsOf(options)).toMatchObject({ usesFxaa: true, usesDebanding: true, keepsAlpha: true });
  });

  it('carries the colour correction it is given', () => {
    const lut = { raw: srgbTexture(), decoding: srgbTexture(), isOneDimensional: true };
    expect(settingsOf(optionsWith({}, { colorCorrection: lut })).colorCorrection).toBe(lut);
  });
});

describe('GodotToneMapper.render', () => {
  const blurred = { blur: { ...PRACTICAL_DOF_DEFAULTS, farEnabled: true }, bokeh: DOF_PROJECT_DEFAULTS };

  function frameWithDepth(): THREE.WebGLRenderTarget {
    const frame = new THREE.WebGLRenderTarget(4, 4);
    frame.depthTexture = new THREE.DepthTexture(4, 4);
    return frame;
  }

  it('resets luminance history across a break in auto exposure', () => {
    const { chain } = recordingChain();
    const autoExposure = { scale: 1, minLuminance: 0, maxLuminance: 1, speed: 1 };
    const options = optionsWith({}, { autoExposure });
    const toneMapper = toneMapperOf(chain, options, null);
    toneMapper.setOptions({ ...options, glow: null });
    expect(chain.restartAdaptation).not.toHaveBeenCalled();
    toneMapper.setOptions({ ...options, autoExposure: null });
    toneMapper.setOptions(options);
    expect(chain.restartAdaptation).toHaveBeenCalledTimes(1);
  });

  it('sets the luminance outright on each frame of a loading view and the first after it', () => {
    const { chain } = recordingChain();
    const work = createViewWork();
    const toneMapper = toneMapperOf(chain, optionsWith({}), work);
    const frame = new THREE.WebGLRenderTarget(4, 4);
    const end = work.modules.begin();
    toneMapper.render(RENDERER, frame, null, null);
    end();
    toneMapper.render(RENDERER, frame, null, null);
    toneMapper.render(RENDERER, frame, null, null);
    expect(vi.mocked(chain.restartAdaptation)).toHaveBeenCalledTimes(2);
  });

  it('paces the first frame at no time step', () => {
    const { chain, frames } = recordingChain();
    toneMapperOf(chain, optionsWith({}), null).render(
      RENDERER,
      new THREE.WebGLRenderTarget(4, 4),
      null,
      null
    );
    expect(frames[0]!.timeStep).toBe(0);
  });

  it("blurs through the camera's planes and the frame's depth", () => {
    const { chain, frames } = recordingChain();
    const frame = frameWithDepth();
    const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 50);
    toneMapperOf(chain, optionsWith({}, { dof: blurred }), null).render(RENDERER, frame, null, camera);
    expect(frames[0]!.settings.depthOfField?.view).toEqual({
      depth: frame.depthTexture,
      zNear: 0.1,
      zFar: 50,
      isOrthogonal: false,
    });
  });

  it('marks an orthographic camera orthogonal', () => {
    const { chain, frames } = recordingChain();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 20);
    toneMapperOf(chain, optionsWith({}, { dof: blurred }), null).render(
      RENDERER,
      frameWithDepth(),
      null,
      camera
    );
    expect(frames[0]!.settings.depthOfField?.view.isOrthogonal).toBe(true);
  });

  it('blurs nothing without a camera to place the planes (edge case)', () => {
    const { chain, frames } = recordingChain();
    toneMapperOf(chain, optionsWith({}, { dof: blurred }), null).render(
      RENDERER,
      frameWithDepth(),
      null,
      null
    );
    expect(frames[0]!.settings.depthOfField).toBeUndefined();
  });
});
