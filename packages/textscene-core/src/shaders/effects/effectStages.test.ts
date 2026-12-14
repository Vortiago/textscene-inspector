import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { effectStageReader, readEffectStages } from './effectStages.js';

function rendererReading(value: number) {
  const readRenderTargetPixels = vi.fn((...args: unknown[]) => (args[5] as Uint8Array).fill(value));
  const pixelStorei = vi.fn();
  const gl = {
    getContext: () => ({ PACK_ALIGNMENT: 0x0d05 }),
    state: { getParameter: () => 4, pixelStorei },
    readRenderTargetPixels,
  } as unknown as THREE.WebGLRenderer;
  return { gl, readRenderTargetPixels, pixelStorei };
}

describe('effectStageReader', () => {
  it('reads nothing while no read runs', () => {
    const { gl, readRenderTargetPixels } = rendererReading(1);

    expect(effectStageReader()).toBeNull();
    effectStageReader()?.(gl, 'trace', new THREE.WebGLRenderTarget(2, 2));

    expect(readRenderTargetPixels).not.toHaveBeenCalled();
  });

  it("keeps the last frame's texels of each stage and size", () => {
    const end = readEffectStages();
    const target = new THREE.WebGLRenderTarget(2, 1);

    const first = rendererReading(1);
    const last = rendererReading(7);
    effectStageReader()!(first.gl, 'trace', target);
    effectStageReader()!(last.gl, 'trace', target);
    expect(last.readRenderTargetPixels.mock.calls[0]![5]).toBe(
      first.readRenderTargetPixels.mock.calls[0]![5]
    );
    const stages = end();

    expect(stages.map(({ name, width, height, type }) => ({ name, width, height, type }))).toEqual([
      { name: 'trace', width: 2, height: 1, type: 'byte' },
    ]);
    expect([...stages[0]!.texels]).toEqual(Array(8).fill(7));
  });

  it('stops reading once the read ends', () => {
    readEffectStages()();
    const { gl, readRenderTargetPixels } = rendererReading(1);

    effectStageReader()?.(gl, 'trace', new THREE.WebGLRenderTarget(2, 2));

    expect(readRenderTargetPixels).not.toHaveBeenCalled();
  });

  it.each([THREE.FloatType, THREE.UnsignedByteType])(
    'packs odd single-channel rows and restores alignment for type %i',
    (type) => {
      const end = readEffectStages();
      const { gl, pixelStorei } = rendererReading(5);
      effectStageReader()!(gl, 'depth', new THREE.WebGLRenderTarget(3, 2, { format: THREE.RedFormat, type }));
      const [stage] = end();
      expect(stage?.channels).toBe(1);
      expect(stage?.texels).toHaveLength(6);
      expect(pixelStorei.mock.calls).toEqual([
        [0x0d05, 1],
        [0x0d05, 4],
      ]);
    }
  );

  it('restores alignment on a failed read and keeps a newer read active', () => {
    const older = readEffectStages();
    const end = readEffectStages();
    older();
    const { gl, pixelStorei, readRenderTargetPixels } = rendererReading(6);
    readRenderTargetPixels.mockImplementationOnce(() => {
      throw new Error('lost context');
    });
    try {
      expect(() =>
        effectStageReader()!(gl, 'mip', new THREE.WebGLRenderTarget(3, 3, { format: THREE.RedFormat }))
      ).toThrow('lost context');
      expect(pixelStorei.mock.calls.at(-1)).toEqual([0x0d05, 4]);
    } finally {
      end();
    }
  });
});
