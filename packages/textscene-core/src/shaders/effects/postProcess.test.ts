import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace';
import { oneBackendBuilds } from '../generatedShader.testkit.js';
import { registerNodesHandler } from '../pipeline/nodeObject.js';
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

  it.each([THREE.SRGBColorSpace, THREE.LinearSRGBColorSpace])(
    'reuses the tone map only for the same colour correction format with %s output',
    async (outputColorSpace) => {
      const actual = await vi.importActual<typeof import('../template/compute/drawCompute.js')>(
        '../template/compute/drawCompute.js'
      );
      const chain = new PostProcess();
      const frame = frameOf(16, 16);
      const red = new THREE.Data3DTexture(new Uint8Array([96]), 1, 1, 1);
      red.format = THREE.RedFormat;
      const gray = recordGodotFormat(red.clone(), 'Lum8');
      const rgba = new THREE.Data3DTexture(new Uint8Array([255, 0, 255, 255]), 1, 1, 1);
      const build = oneBackendBuilds();
      const programs = new Map<string, string>();
      const keys: string[] = [];
      const renderer = {
        ...RENDERER,
        outputColorSpace,
        properties: { has: () => false },
        render(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>) {
          const key = mesh.material.customProgramCacheKey();
          keys.push(key);
          if (!programs.has(key)) programs.set(key, build(mesh.material).fragment);
        },
      } as unknown as THREE.WebGLRenderer;
      registerNodesHandler(renderer, { setObject() {} });
      function draw(texture: THREE.Texture) {
        const colorCorrection = {
          isOneDimensional: false,
          raw: outputColorSpace === THREE.SRGBColorSpace ? texture : rgba,
          decoding: outputColorSpace === THREE.SRGBColorSpace ? rgba : texture,
        };
        chain.render(renderer, frame, null, { ...SETTINGS, colorCorrection }, 0);
        const call = vi.mocked(drawCompute).mock.lastCall!;
        expect(call[2].source_color_correction).toBe(texture);
        const node = call[1].textures.get('source_color_correction')!;
        const placeholder = node.value;
        actual.drawCompute(...call);
        expect(node.value).toBe(placeholder);
        return call[1].mesh.material;
      }
      const first = draw(gray);
      const firstVersion = first.version;
      expect(draw(gray.clone())).toBe(first);
      expect(first.version).toBe(firstVersion);
      const second = draw(rgba);
      expect(second).not.toBe(first);
      const secondVersion = second.version;
      expect(draw(rgba.clone())).toBe(second);
      expect(second.version).toBe(secondVersion);
      const third = draw(red);
      expect(draw(gray)).toBe(first);
      expect(draw(rgba)).toBe(second);
      expect(programs.size).toBe(3);
      const [grayKey, , rgbaKey, , redKey] = keys;
      expect(keys).toEqual([grayKey, grayKey, rgbaKey, rgbaKey, redKey, grayKey, rgbaKey]);
      const opaque = /vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/;
      expect(programs.get(grayKey!)).toMatch(opaque);
      expect(programs.get(rgbaKey!)).not.toMatch(opaque);
      expect(programs.get(redKey!)).not.toMatch(opaque);
      const disposed = [first, second, third].map((material) => vi.spyOn(material, 'dispose'));
      chain.dispose();
      for (const dispose of disposed) expect(dispose).toHaveBeenCalledOnce();
    }
  );
});
