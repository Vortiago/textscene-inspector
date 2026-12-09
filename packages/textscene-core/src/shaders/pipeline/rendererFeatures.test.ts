import { describe, expect, it } from 'vitest';
import { backendOf, drawsFeature } from './rendererFeatures.js';

describe('the renderer feature table', () => {
  it('drops a depth-reading effect under 3D MSAA on WebGL 2, which has no multisampled sampler', () => {
    expect(drawsFeature('webgl2', 'depthEffectsUnderMsaa')).toBe(false);
  });

  it('draws it on WebGPU', () => {
    expect(drawsFeature('webgpu', 'depthEffectsUnderMsaa')).toBe(true);
  });

  it("names a WebGL renderer's backend webgl2", () => {
    expect(backendOf({ isWebGLRenderer: true })).toBe('webgl2');
  });

  it("names a WebGPU renderer's backend webgpu", () => {
    expect(backendOf({ isWebGPURenderer: true })).toBe('webgpu');
  });
});
