import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { nodeTestRenderer } from '../../../testing/nodeTestRenderer';
import { testRenderer } from '../../../testing/recordingWebGL';
import { createSkyLayers } from './octmapArrays';
import { drawCubeToOctmap, drawRadianceMip } from './radianceCopies';

/** The material and target of each draw `renderer` makes while `copy` runs. */
function drawsOf(renderer: THREE.WebGLRenderer, copy: () => void) {
  const draws: { material: THREE.Material; target: THREE.WebGLRenderTarget | null }[] = [];
  const render = renderer.render.bind(renderer);
  vi.spyOn(renderer, 'render').mockImplementation((drawn, camera) => {
    draws.push({
      material: (drawn as THREE.Mesh).material as THREE.Material,
      target: renderer.getRenderTarget(),
    });
    render(drawn, camera);
  });
  copy();
  vi.restoreAllMocks();
  return draws;
}

const BAKE = { radianceFilter: 'importance-sample', radianceSize: 32 } as const;

describe('drawCubeToOctmap', () => {
  it('draws one node pass over the octmap', async () => {
    const { renderer } = await nodeTestRenderer();
    const cube = new THREE.WebGLCubeRenderTarget(8);
    const octmap = new THREE.WebGLRenderTarget(80, 80);

    const draws = drawsOf(renderer, () => drawCubeToOctmap(renderer, cube.texture, octmap, 0.8));

    expect(draws.map(({ material, target }) => [material.type, target])).toEqual([['NodeMaterial', octmap]]);
  });

  it('draws an octmap one texel wide (edge case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const octmap = new THREE.WebGLRenderTarget(1, 1);

    const draws = drawsOf(renderer, () =>
      drawCubeToOctmap(renderer, new THREE.WebGLCubeRenderTarget(1).texture, octmap, 1)
    );

    expect(draws.map(({ target }) => target)).toEqual([octmap]);
  });

  it('refuses a renderer that draws no node materials (error case)', async () => {
    const { renderer } = await testRenderer();

    expect(() =>
      drawCubeToOctmap(
        renderer,
        new THREE.WebGLCubeRenderTarget(8).texture,
        new THREE.WebGLRenderTarget(4, 4),
        0.8
      )
    ).toThrow('expected a nodes handler');
  });

  it("hands a draw's failure to the caller (error case)", async () => {
    const { renderer } = await nodeTestRenderer();
    vi.spyOn(renderer, 'render').mockImplementation(() => {
      throw new Error('context lost');
    });

    expect(() =>
      drawCubeToOctmap(
        renderer,
        new THREE.WebGLCubeRenderTarget(8).texture,
        new THREE.WebGLRenderTarget(4, 4),
        0.8
      )
    ).toThrow('context lost');
    vi.restoreAllMocks();
  });
});

describe('drawRadianceMip', () => {
  it('draws one node pass over the target', async () => {
    const { renderer } = await nodeTestRenderer();
    const layers = createSkyLayers(BAKE);
    const half = new THREE.WebGLRenderTarget(40, 40);

    const draws = drawsOf(renderer, () => drawRadianceMip(renderer, layers.target.texture, 1, half));

    expect(draws.map(({ material, target }) => [material.type, target])).toEqual([['NodeMaterial', half]]);
  });

  it('copies the last mip of the layers (edge case)', async () => {
    const { renderer } = await nodeTestRenderer();
    const layers = createSkyLayers(BAKE);
    const lastMip = layers.layout.downsampledSizes.length;
    const last = new THREE.WebGLRenderTarget(10, 10);

    const draws = drawsOf(renderer, () => drawRadianceMip(renderer, layers.target.texture, lastMip, last));

    expect(draws.map(({ target }) => target)).toEqual([last]);
  });

  it("hands a draw's failure to the caller (error case)", async () => {
    const { renderer } = await nodeTestRenderer();
    vi.spyOn(renderer, 'render').mockImplementation(() => {
      throw new Error('context lost');
    });

    expect(() =>
      drawRadianceMip(renderer, createSkyLayers(BAKE).target.texture, 1, new THREE.WebGLRenderTarget(4, 4))
    ).toThrow('context lost');
    vi.restoreAllMocks();
  });
});
