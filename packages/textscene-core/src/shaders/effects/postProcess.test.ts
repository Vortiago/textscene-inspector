import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawCompute } from '../template/compute/drawCompute.js';
import { drawGlowLevel } from './gaussianGlow.js';
import { reduceLuminance } from './luminance.js';
import { PostProcess, type PostProcessGlow, type PostProcessSettings } from './postProcess.js';

vi.mock('../template/compute/drawCompute.js', () => ({ drawCompute: vi.fn() }));
vi.mock('./gaussianGlow.js', () => ({ drawGlowLevel: vi.fn() }));
vi.mock('./luminance.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./luminance.js')>()),
  reduceLuminance: vi.fn(),
}));

const RENDERER = {
  autoClear: true,
  outputColorSpace: THREE.SRGBColorSpace,
  getRenderTarget: () => null,
  getActiveCubeFace: () => 0,
  getActiveMipmapLevel: () => 0,
  setRenderTarget: () => undefined,
} as unknown as THREE.WebGLRenderer;

const GLOW: PostProcessGlow = {
  levels: [0, 0, 1, 0, 0, 0, 0],
  strength: 1,
  bloom: 0,
  hdrBleedThreshold: 1,
  hdrBleedScale: 2,
  luminanceCap: 12,
  blendMode: 2,
  intensity: 0.8,
  mapStrength: 0,
  usesBicubicUpscale: false,
};

const SETTINGS: PostProcessSettings = {
  glow: GLOW,
  autoExposure: { scale: 0.4, minLuminance: 0, maxLuminance: 8, speed: 0.5 },
  adjustments: { brightness: 1.2, contrast: 1, saturation: 1 },
  toneMapper: 0,
  toneMapperParams: [0, 0, 0, 0],
  exposure: 1,
  white: 1,
  usesFxaa: false,
  usesDebanding: false,
  keepsAlpha: false,
};

const frameOf = (width: number, height: number) => ({ texture: new THREE.Texture(), width, height });

/** The tone map's values on the last draw. */
const toneMapValues = () => vi.mocked(drawCompute).mock.lastCall![2] as Record<string, unknown>;

beforeEach(() => vi.clearAllMocks());

describe('PostProcess', () => {
  it('blurs each glow level up to the last weighed one and reduces the luminance', () => {
    new PostProcess().render(RENDERER, frameOf(64, 64), null, SETTINGS, 0);
    expect(vi.mocked(drawGlowLevel).mock.calls.length).toBe(3);
    expect(vi.mocked(reduceLuminance)).toHaveBeenCalledOnce();
    expect(toneMapValues()).toHaveProperty('source_glow');
  });

  it('draws the tone map alone below 8 px a side, as renderer_scene_render_rd.cpp:466 skips the effects', () => {
    new PostProcess().render(RENDERER, frameOf(64, 7), null, SETTINGS, 0);
    expect(vi.mocked(drawGlowLevel)).not.toHaveBeenCalled();
    expect(vi.mocked(reduceLuminance)).not.toHaveBeenCalled();
    expect(toneMapValues()).not.toHaveProperty('source_glow');
    expect(toneMapValues()).not.toHaveProperty('source_auto_exposure');
  });

  it('keeps the effects at exactly 8 px a side (edge case)', () => {
    new PostProcess().render(RENDERER, frameOf(8, 8), null, SETTINGS, 0);
    expect(vi.mocked(reduceLuminance)).toHaveBeenCalledOnce();
  });

  it('sets the luminance outright only on the first frame under an auto exposure', () => {
    const chain = new PostProcess();
    chain.render(RENDERER, frameOf(16, 16), null, SETTINGS, 0);
    chain.render(RENDERER, frameOf(16, 16), null, SETTINGS, 0.1);
    const isSetByFrame = vi.mocked(reduceLuminance).mock.calls.map((call) => call[3].isSet);
    expect(isSetByFrame).toEqual([true, false]);
  });

  it('sets the luminance outright again after restartAdaptation', () => {
    const chain = new PostProcess();
    chain.render(RENDERER, frameOf(16, 16), null, SETTINGS, 0);
    chain.restartAdaptation();
    chain.render(RENDERER, frameOf(16, 16), null, SETTINGS, 0.1);
    expect(vi.mocked(reduceLuminance).mock.lastCall![3].isSet).toBe(true);
  });

  it('reuses its tone map draw across frames of one variant', () => {
    const chain = new PostProcess();
    chain.render(RENDERER, frameOf(16, 16), null, SETTINGS, 0);
    chain.render(RENDERER, frameOf(16, 16), null, { ...SETTINGS, exposure: 2 }, 0.1);
    const [first, second] = vi.mocked(drawCompute).mock.calls.filter((call) => 'source_color' in call[2]);
    expect(second![1]).toBe(first![1]);
  });
});
