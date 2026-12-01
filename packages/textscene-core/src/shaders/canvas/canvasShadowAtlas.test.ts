// @vitest-environment happy-dom
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_LIGHTS_PER_RENDER } from '../../godot/rendering/rendering.js';
import * as logger from '../../logger.js';
import { storedReal as f } from '../../godot/math/real.js';
import { occluderGeometry } from './canvasOcclusion.js';
import { CanvasShadowAtlas, type ShadowOccluder } from './canvasShadowAtlas.js';

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const OUTSIDE_TARGET = new THREE.WebGLRenderTarget(1, 1);

/** A renderer that records its draws and its target, with Godot's own settings off. */
function rendererStub(drawsFloatColour = true) {
  const gl = {
    extensions: { has: (name: string) => name === 'EXT_color_buffer_float' && drawsFloatColour },
    autoClear: true,
    toneMapping: THREE.ACESFilmicToneMapping,
    outputColorSpace: THREE.SRGBColorSpace,
    target: OUTSIDE_TARGET as THREE.WebGLRenderTarget | null,
    getRenderTarget: () => gl.target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: vi.fn((target: THREE.WebGLRenderTarget | null) => (gl.target = target)),
    getContext: () => ({ COLOR: 0, DEPTH: 1, clearBufferfv: vi.fn() }),
    state: { buffers: { color: { setMask: vi.fn() }, depth: { setMask: vi.fn() } } },
    render: vi.fn(),
  };
  return gl;
}

const asRenderer = (gl: ReturnType<typeof rendererStub>) => gl as unknown as THREE.WebGLRenderer;

const occluder = (): ShadowOccluder => ({
  geometry: occluderGeometry([0, 0, 10, 0]),
  cullMode: 0,
  onScreen: IDENTITY,
});

afterEach(() => vi.restoreAllMocks());

describe('CanvasShadowAtlas.drawing', () => {
  it('gives the renderer back its target and settings after the draws', () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(256);
    atlas.drawing(asRenderer(gl), () => {
      gl.autoClear = true;
      gl.target = atlas.target;
    });
    expect([gl.target, gl.autoClear, gl.toneMapping, gl.outputColorSpace]).toEqual([
      OUTSIDE_TARGET,
      true,
      THREE.ACESFilmicToneMapping,
      THREE.SRGBColorSpace,
    ]);
  });

  it('gives them back when a draw throws', () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(256);
    const failing = () =>
      atlas.drawing(asRenderer(gl), () => {
        gl.target = atlas.target;
        throw new Error('draw failed');
      });
    expect(failing).toThrow('draw failed');
    expect(gl.target).toBe(OUTSIDE_TARGET);
  });
});

describe('CanvasShadowAtlas without float colour targets', () => {
  it('warns once a renderer that it draws no shadow', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const gl = rendererStub(false);
    const atlas = new CanvasShadowAtlas(256);
    atlas.drawing(asRenderer(gl), () => undefined);
    atlas.drawing(asRenderer(gl), () => undefined);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not warn a renderer that draws float colour', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    new CanvasShadowAtlas(256).drawing(asRenderer(rendererStub()), () => undefined);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('CanvasShadowAtlas.drawPositional', () => {
  it("draws each listed occluder in each of the four quadrants, with the light's rows and depth range", () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(256);
    const occluders = [occluder(), occluder()];
    atlas.setOccluders(occluders);
    const light = { onScreen: { ...IDENTITY, tx: 5, ty: 7 }, radius: 100.3 };

    const shadow = atlas.drawPositional(asRenderer(gl), 3, light, occluders, [1]);

    expect(gl.render).toHaveBeenCalledTimes(4);
    expect(shadow.zFar).toBe(f(100.3 * 1.1));
    expect(shadow.yOffset).toBe(7 / (MAX_LIGHTS_PER_RENDER * 2));
    expect(shadow.matrix).toMatchObject({ tx: -5, ty: -7 });
  });

  it("places the quadrants at whole quarters of an atlas size that 4 does not divide, as Godot's (`:1095`)", () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(2050);
    const occluders = [occluder()];
    atlas.setOccluders(occluders);
    const quadrants: number[][] = [];
    gl.render.mockImplementation(
      () => void quadrants.push([atlas.target.viewport.x, atlas.target.viewport.z])
    );
    atlas.drawPositional(asRenderer(gl), 0, { onScreen: IDENTITY, radius: 10 }, occluders, [0]);
    expect(quadrants).toEqual([
      [0, 512],
      [512, 512],
      [1024, 512],
      [1536, 512],
    ]);
  });

  it('draws no occluder for a light that lists none', () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(256);
    atlas.setOccluders([]);
    atlas.drawPositional(asRenderer(gl), 0, { onScreen: IDENTITY, radius: 10 }, [], []);
    expect(gl.render).not.toHaveBeenCalled();
  });
});

describe('CanvasShadowAtlas.drawDirectional', () => {
  // A light down +y over a 100 by 100 view: its view edge is 50 back from the centre (`:1146`).
  const light = {
    onScreen: { ...IDENTITY, tx: 0, ty: 0 },
    cullDistance: 10,
    clip: { x: 0, y: 0, w: 100, h: 100 },
  };

  it('draws each occluder once, with a depth of twice the edge distance plus max_distance', () => {
    const gl = rendererStub();
    const atlas = new CanvasShadowAtlas(256);
    const shadow = atlas.drawDirectional(asRenderer(gl), 0, light, [occluder(), occluder()]);
    expect(gl.render).toHaveBeenCalledTimes(2);
    expect(shadow.zFar).toBe(110);
  });

  it("maps the view's centre to the middle of the light's row", () => {
    const atlas = new CanvasShadowAtlas(256);
    const { matrix } = atlas.drawDirectional(asRenderer(rendererStub()), 0, light, []);
    expect(matrix.a * 50 + matrix.c * 50 + matrix.tx).toBeCloseTo(0.5, 6);
  });
});

describe('CanvasShadowAtlas.dispose', () => {
  it('frees its target, its two materials and the occluder transforms', () => {
    const atlas = new CanvasShadowAtlas(256);
    const targetDispose = vi.spyOn(atlas.target, 'dispose');
    const textureDispose = vi.spyOn(THREE.DataTexture.prototype, 'dispose');
    const materialDispose = vi.spyOn(THREE.Material.prototype, 'dispose');

    atlas.dispose();

    expect([targetDispose, textureDispose, materialDispose].map((spy) => spy.mock.calls.length)).toEqual([
      1, 1, 2,
    ]);
  });
});
