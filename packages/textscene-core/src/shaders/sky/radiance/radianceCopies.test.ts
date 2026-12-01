import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { nodeTestRenderer } from '../../../testing/nodeTestRenderer';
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
});

describe('drawRadianceMip', () => {
  it('draws one node pass over the target', async () => {
    const { renderer } = await nodeTestRenderer();
    const layers = createSkyLayers(BAKE);
    const half = new THREE.WebGLRenderTarget(40, 40);

    const draws = drawsOf(renderer, () => drawRadianceMip(renderer, layers.target.texture, 1, half));

    expect(draws.map(({ material, target }) => [material.type, target])).toEqual([['NodeMaterial', half]]);
  });
});
