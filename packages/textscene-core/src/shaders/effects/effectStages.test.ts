import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { withMipLevels } from '../pipeline/mipLevels.js';
import { effectStageReader } from './effectStageReader.js';
import { readEffectStages } from './effectStages.js';

function rendererReading(value: number, framebuffer: unknown = 'single') {
  const readPixels = vi.fn((...args: unknown[]) => (args[6] as Uint8Array).fill(value));
  const pixelStorei = vi.fn();
  const bindFramebuffer = vi.fn();
  const getError = vi.fn(() => 0);
  const gl = {
    PACK_ALIGNMENT: 0x0d05,
    READ_FRAMEBUFFER: 0x8ca8,
    READ_FRAMEBUFFER_BINDING: 0x8caa,
    RED: 0x1903,
    RGBA: 0x1908,
    FLOAT: 0x1406,
    HALF_FLOAT: 0x140b,
    UNSIGNED_BYTE: 0x1401,
    NO_ERROR: 0,
    readPixels,
    bindFramebuffer,
    getError,
    getParameter: () => 'prior',
  };
  const renderer = {
    getContext: () => gl,
    state: { getParameter: () => 4, pixelStorei },
    properties: { get: () => ({ __webglFramebuffer: framebuffer }) },
  } as unknown as THREE.WebGLRenderer;
  return { renderer, gl, pixelStorei };
}

describe('effectStageReader', () => {
  it('reads shadow maps only when requested and keeps unrelated targets out of that capture', () => {
    const finish = readEffectStages('shadows');
    try {
      expect(effectStageReader()?.shadowMaps).toBeTypeOf('function');
      const { renderer } = rendererReading(0);
      effectStageReader()!(renderer, 'normal-roughness', new THREE.WebGLRenderTarget(3, 3));
      effectStageReader()!.shadowMaps!(renderer, false, false);
    } finally {
      expect(finish()).toEqual([]);
    }
    const effects = readEffectStages();
    try {
      expect(effectStageReader()?.shadowMaps).toBeUndefined();
    } finally {
      effects();
    }
  });

  it('reads nothing without an active request', () => {
    const { renderer, gl } = rendererReading(1);
    effectStageReader()?.(renderer, 'trace', new THREE.WebGLRenderTarget(2, 2));
    expect(gl.readPixels).not.toHaveBeenCalled();
  });

  it("keeps the last frame's texels for each level and size until the request ends", () => {
    const end = readEffectStages();
    const target = new THREE.WebGLRenderTarget(2, 1);
    const first = rendererReading(1);
    const last = rendererReading(7);
    effectStageReader()!(first.renderer, 'trace', target);
    effectStageReader()!(last.renderer, 'trace', target);
    expect(last.gl.readPixels.mock.calls[0]![6]).toBe(first.gl.readPixels.mock.calls[0]![6]);
    target.setSize(3, 1);
    effectStageReader()!(last.renderer, 'trace', target);
    const stages = end();
    expect(stages).toMatchObject([
      { name: 'trace', width: 2, height: 1, type: 'byte' },
      { name: 'trace', width: 3, height: 1, type: 'byte' },
    ]);
    expect([...stages[0]!.texels]).toEqual(Array(8).fill(7));
    expect(effectStageReader()).toBeNull();
  });

  it('reads every stored mip instead of the currently active level', () => {
    const end = readEffectStages();
    const { renderer, gl } = rendererReading(3, ['base', 'middle', 'last']);
    const screen = withMipLevels(new THREE.WebGLRenderTarget(5, 3, { type: THREE.HalfFloatType }), 3);
    effectStageReader()!(renderer, 'screen copy', screen);
    const stages = end();
    expect(stages.map((s) => [s.level, s.width, s.height, s.texels.byteLength])).toEqual([
      [0, 5, 3, 120],
      [1, 2, 1, 16],
      [2, 1, 1, 8],
    ]);
    expect(gl.bindFramebuffer.mock.calls.map(([, f]) => f)).toEqual([
      'base',
      'prior',
      'middle',
      'prior',
      'last',
      'prior',
    ]);
    expect(gl.readPixels.mock.calls[0]!.slice(4, 6)).toEqual([gl.RGBA, gl.HALF_FLOAT]);
  });

  it('keeps distinct one-pixel targets of a short chain', () => {
    const end = readEffectStages();
    const { renderer } = rendererReading(2);
    const levels = [new THREE.WebGLRenderTarget(1, 1), new THREE.WebGLRenderTarget(1, 1)];
    effectStageReader()!(renderer, 'last frame', levels);
    expect(end().map(({ level }) => level)).toEqual([0, 1]);
  });

  it.each([THREE.FloatType, THREE.UnsignedByteType])(
    'packs odd single-channel rows and restores alignment for type %i',
    (type) => {
      const end = readEffectStages();
      const { renderer, gl, pixelStorei } = rendererReading(5);
      effectStageReader()!(
        renderer,
        'depth',
        new THREE.WebGLRenderTarget(3, 2, { format: THREE.RedFormat, type })
      );
      const [stage] = end();
      expect(stage?.channels).toBe(1);
      expect(stage?.texels).toHaveLength(6);
      expect(gl.readPixels.mock.calls[0]![4]).toBe(gl.RED);
      expect(pixelStorei.mock.calls).toEqual([
        [gl.PACK_ALIGNMENT, 1],
        [gl.PACK_ALIGNMENT, 4],
      ]);
    }
  );

  it('restores the read binding and packing on a GPU error and keeps a newer read active', () => {
    const older = readEffectStages();
    const end = readEffectStages();
    older();
    const { renderer, gl, pixelStorei } = rendererReading(6);
    gl.getError.mockReturnValue(1282);
    try {
      expect(() => effectStageReader()!(renderer, 'mip', new THREE.WebGLRenderTarget(3, 3))).toThrow(
        'GL error 1282 reading mip level 0'
      );
      expect(pixelStorei.mock.calls.at(-1)).toEqual([gl.PACK_ALIGNMENT, 4]);
      expect(gl.bindFramebuffer.mock.calls.at(-1)).toEqual([gl.READ_FRAMEBUFFER, 'prior']);
    } finally {
      end();
    }
  });

  it('rejects unavailable levels and unsupported storage instead of reporting zero pixels', () => {
    const end = readEffectStages();
    const { renderer, gl } = rendererReading(3, []);
    try {
      const read = effectStageReader()!;
      expect(() => read(renderer, 'missing', new THREE.WebGLRenderTarget())).toThrow('Missing framebuffer');
      expect(() => read(renderer, 'x', new THREE.WebGLRenderTarget(1, 1, { type: THREE.IntType }))).toThrow(
        'Unsupported effect texture type'
      );
      expect(() =>
        read(renderer, 'x', new THREE.WebGLRenderTarget(1, 1, { format: THREE.RGFormat }))
      ).toThrow('Unsupported effect format');
      expect(gl.readPixels).not.toHaveBeenCalled();
    } finally {
      end();
    }
  });
});
