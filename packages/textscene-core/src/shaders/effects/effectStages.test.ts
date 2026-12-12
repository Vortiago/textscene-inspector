import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { noteEffectStage, readEffectStages } from './effectStages.js';

function rendererReading(value: number) {
  const readRenderTargetPixels = vi.fn((...args: unknown[]) => (args[5] as Uint8Array).fill(value));
  return { gl: { readRenderTargetPixels } as unknown as THREE.WebGLRenderer, readRenderTargetPixels };
}

describe('noteEffectStage', () => {
  it('reads nothing while no read runs', () => {
    const { gl, readRenderTargetPixels } = rendererReading(1);

    noteEffectStage(gl, 'trace', new THREE.WebGLRenderTarget(2, 2));

    expect(readRenderTargetPixels).not.toHaveBeenCalled();
  });

  it("keeps the last frame's texels of each stage and size", () => {
    const end = readEffectStages();
    const target = new THREE.WebGLRenderTarget(2, 1);

    noteEffectStage(rendererReading(1).gl, 'trace', target);
    noteEffectStage(rendererReading(7).gl, 'trace', target);
    const stages = end();

    expect(stages.map(({ name, width, height, type }) => ({ name, width, height, type }))).toEqual([
      { name: 'trace', width: 2, height: 1, type: 'byte' },
    ]);
    expect([...stages[0]!.texels]).toEqual(Array(8).fill(7));
  });

  it('stops reading once the read ends', () => {
    readEffectStages()();
    const { gl, readRenderTargetPixels } = rendererReading(1);

    noteEffectStage(gl, 'trace', new THREE.WebGLRenderTarget(2, 2));

    expect(readRenderTargetPixels).not.toHaveBeenCalled();
  });
});
