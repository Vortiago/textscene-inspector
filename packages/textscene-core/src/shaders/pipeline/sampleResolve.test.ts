import { describe, expect, it, onTestFinished } from 'vitest';
import { nodeTestRenderer } from '../../testing/nodeTestRenderer.js';
import { wrapSceneRender } from './drawScope.js';
import { PrepassBuffers } from './prepassBuffers.js';
import { sampleResolveOf } from './sampleResolve.js';

describe('the sample resolve', () => {
  it.each([2, 4, 8])(
    'reads each of %i depth and normal pairs at the same index, only during the draw',
    async (samples) => {
      const { renderer } = await nodeTestRenderer();
      const buffers = new PrepassBuffers({ width: 64, height: 32, samples }, null);
      const pass = sampleResolveOf(renderer, samples);
      onTestFinished(() => buffers.dispose());
      const sources = [...pass.textures.values()];
      const placeholders = sources.map((source) => source.value);
      let draws = 0;
      onTestFinished(
        wrapSceneRender(renderer, (render) => (mesh, camera) => {
          expect(mesh).toBe(pass.mesh);
          draws++;
          buffers.samplePrepasses.forEach((target, index) => {
            expect(pass.textures.get(`depth${index}`)?.value).toBe(target.depthTexture);
            expect(pass.textures.get(`normalRoughness${index}`)?.value).toBe(target.texture);
          });
          return render(mesh, camera);
        })
      );
      buffers.resolve(renderer);
      expect(draws).toBe(1);
      sources.forEach((source, index) => expect(source.value).toBe(placeholders[index]));
    }
  );

  it('restores the inputs of a failed pass for the next viewport', async () => {
    const { renderer } = await nodeTestRenderer();
    const buffers = new PrepassBuffers({ width: 16, height: 8, samples: 4 }, null);
    const pass = sampleResolveOf(renderer, 4);
    onTestFinished(() => buffers.dispose());
    const sources = [...pass.textures.values()];
    const placeholders = sources.map((source) => source.value);
    const stop = wrapSceneRender(renderer, () => () => {
      throw new Error('resolve interrupted');
    });
    try {
      expect(() => buffers.resolve(renderer)).toThrow('resolve interrupted');
      sources.forEach((source, index) => expect(source.value).toBe(placeholders[index]));
    } finally {
      stop();
    }
    buffers.resolve(renderer);
    expect(renderer.getRenderTarget()).toBe(buffers.resolved);
  });

  it('shares one program across viewport sizes and keeps sample counts and renderers distinct', async () => {
    const { renderer } = await nodeTestRenderer();
    const other = await nodeTestRenderer();
    const pass = sampleResolveOf(renderer, 4);
    expect(sampleResolveOf(other.renderer, 4)).not.toBe(pass);
    expect(sampleResolveOf(renderer, 8)).not.toBe(pass);
    for (const side of [64, 1]) {
      const buffers = new PrepassBuffers({ width: side, height: side, samples: 4 }, null);
      buffers.resolve(renderer);
      expect(sampleResolveOf(renderer, 4)).toBe(pass);
      buffers.dispose();
    }
    expect(renderer.info.programs).toHaveLength(1);
  });
});
