import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copyTexels } from '../../pipeline/copyTexels.js';
import { drawComputeReading, type PassValues } from './drawCompute.js';
import type { ComputeDraw } from './emitComputePass.js';
import { TILE_BYTES_AT_MOST } from './groupBatches.js';
import type { ComputeTarget } from './computePasses.js';
import { canDrawResource, canReadBackTarget, TiledDispatch } from './tiledDispatch.js';

vi.mock('./drawCompute.js', () => ({ drawComputeReading: vi.fn() }));
vi.mock('../../pipeline/copyTexels.js', () => ({ copyTexels: vi.fn() }));

function renderer() {
  return {
    autoClear: true,
    capabilities: { maxTextureSize: 4096 },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget() {},
  } as unknown as THREE.WebGLRenderer;
}

function pass(target: object): ComputeDraw {
  return {
    groupSize: [2, 2, 1],
    target,
    mesh: new THREE.Mesh(),
    textures: new Map([
      ['compute_shared_a', { value: new THREE.Texture() }],
      ['compute_shared_b', { value: new THREE.Texture() }],
    ]),
  } as unknown as ComputeDraw;
}

function write(name: string, phase: number, length = 4): ComputeDraw {
  return pass({ kind: 'tile', phase, ordinal: 0, array: { name, length, elementType: 'float' } });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('the lifetime of shared tile images', () => {
  it('shares writes in one phase, reads the previous phase and starts each dispatch empty', () => {
    const gl = renderer();
    const draws = [
      write('a', 0),
      write('a', 0),
      write('b', 0),
      write('a', 1),
      write('a', 2),
      pass({ kind: 'image', name: 'image' }),
    ];
    const dispatch = new TiledDispatch(draws);
    const target = new THREE.WebGLRenderTarget(8, 8);
    const seen: { a: unknown; b: unknown; into: THREE.Texture }[] = [];
    vi.mocked(drawComputeReading).mockImplementation((_gl, _draw, sources, output) => {
      const shared = sources[1]!;
      seen.push({ a: shared.compute_shared_a, b: shared.compute_shared_b, into: output!.texture });
    });
    const image = { target, size: [8, 8] as const };
    for (const count of [4, 3, 4]) {
      seen.length = 0;
      vi.mocked(copyTexels).mockClear();
      dispatch.run(gl, [count, count, 1], {}, image);
      const first = seen[0]!.into;
      const second = seen[3]!.into;
      const b = seen[2]!.into;
      const empty = seen[0]!.a;
      expect(empty).toBeInstanceOf(THREE.DataTexture);
      expect(seen[1]!.into).toBe(first);
      expect(seen[2]!.a).toBe(empty);
      expect(seen[2]!.b).toBe(empty);
      expect(second).not.toBe(first);
      expect(seen[3]!.a).toBe(first);
      expect(seen[3]!.b).toBe(b);
      expect(seen[4]!.a).toBe(second);
      expect(seen[4]!.into).toBe(first);
      expect(seen[5]!.a).toBe(first);
      expect(seen[5]!.b).toBe(b);
      expect(seen[5]!.into).toBe(target.texture);
      expect(first.image).toMatchObject({ width: 2 * count });
      expect(vi.mocked(copyTexels).mock.calls.map((call) => call[1])).toEqual([first, second]);
    }
    dispatch.dispose();
    target.dispose();
  });

  it.each([true, false])(
    'drops caller inputs after errors and successful runs, layered %s',
    (isEachLayer) => {
      const gl = renderer();
      const dispatch = new TiledDispatch([write('a', 0), pass({ kind: 'image', name: 'out', isEachLayer })]);
      const image = { target: new THREE.WebGLRenderTarget(4, 4), size: [4, 4] as const };
      const bindings: (readonly PassValues[])[] = [];
      let fail = true;
      let inputs = { colour: new THREE.Texture() };
      vi.mocked(drawComputeReading).mockImplementation((_gl, _draw, sources, output) => {
        bindings.push(sources);
        expect(sources[0]).toBe(inputs);
        if (output !== image.target) {
          expect(sources[1]!.compute_shared_a).toBeInstanceOf(THREE.DataTexture);
        } else if (fail) throw new Error('failed image pass');
      });
      const run = () => dispatch.run(gl, [2, 2, 1], inputs, image);
      expect(run).toThrow('failed image pass');
      expect(gl.autoClear).toBe(true);
      expect(bindings).toHaveLength(2);
      for (const sources of bindings) expect(sources[0]).not.toBe(inputs);
      fail = false;
      inputs = { colour: new THREE.Texture() };
      run();
      expect(bindings).toHaveLength(4);
      for (const sources of bindings) expect(sources[0]).not.toBe(inputs);
      dispatch.dispose();
      image.target.dispose();
    }
  );
});

describe('the tile footprint of a dispatch', () => {
  const dispatch = new TiledDispatch([write('a', 0), write('a', 1), write('b', 0)]);

  it('counts each array once, as a pair of float RGBA targets of a tile per group', () => {
    expect(dispatch.footprintOf([3, 5, 1]).bytes).toBe(2 * (2 * 6 * 10 * 16));
  });

  it('names the tallest tile target, which stacks the layers of the groups', () => {
    expect(dispatch.footprintOf([3, 5, 2]).height).toBe(20);
  });
});

describe('the batches of a dispatch', () => {
  const tiles = new TiledDispatch([write('a', 0)]);

  it('runs a dispatch whose tiles fit the device all at once', () => {
    expect(tiles.batchRows([3, 5, 1], 64)).toBeUndefined();
  });

  it('runs a dispatch whose tiles pass the device in batches of the rows that fit', () => {
    expect(tiles.batchRows([3, 50, 1], 64)).toBe(32);
  });

  it('finds the footprint once for a dispatch of unchanged size, as each frame runs it', () => {
    const sized = new TiledDispatch([write('a', 0)]);
    const footprintOf = vi.spyOn(sized, 'footprintOf');
    sized.batchRows([3, 50, 1], 64);
    const found = footprintOf.mock.calls.length;
    sized.batchRows([3, 50, 1], 64);
    expect(footprintOf).toHaveBeenCalledTimes(found);
  });

  it('finds no footprint for a dispatch with no shared array', () => {
    const imageOnly = new TiledDispatch([pass({ kind: 'image', name: 'i' })]);
    const footprintOf = vi.spyOn(imageOnly, 'footprintOf');
    expect(imageOnly.batchRows([3, 50, 1], 64)).toBeUndefined();
    expect(footprintOf).not.toHaveBeenCalled();
  });

  it('refuses a batch where a draw writes each layer of an image', () => {
    const layered = new TiledDispatch([write('a', 0), pass({ kind: 'image', name: 'i', isEachLayer: true })]);
    expect(layered.batchRows([3, 50, 1], 64)).toBe(0);
  });

  it('keeps no more tile memory than the bound when the last batch takes fewer rows', () => {
    const batched = new TiledDispatch([write('a', 0, 65_536)]);
    batched.run(renderer(), [16, 15, 1], {}, new Map());
    expect(batched.tileBytes).toBeLessThanOrEqual(TILE_BYTES_AT_MOST);
    batched.dispose();
  });

  it('counts the bytes its writer and entry tables keep, each once, in JS and on the GPU', () => {
    const array = { name: 'a', length: 1000, elementType: 'float' };
    const table = (fill: string, ordinal: number) =>
      pass({ kind: 'tile', phase: 0, ordinal, array, fill, layers: 1, writers: new Array(1000).fill(-1) });
    const tabled = new TiledDispatch([table('writer', 0), table('writer', 1), table('entry', 0)]);
    expect(tabled.tableBytes).toBe(2 * 1000 * 16 * 2);
  });
});

describe('canDrawResource', () => {
  it.each(['image2D', 'sampler2D'])('holds for %s', (type) => {
    expect(canDrawResource(type)).toBe(true);
  });

  it.each(['image3D', 'sampler2DArray', 'samplerCube', 'sampler2DShadow', 'image2DArray', ''])(
    'does not hold for %s',
    (type) => {
      expect(canDrawResource(type)).toBe(false);
    }
  );

  it('does not hold for a type that only contains a 2D name', () => {
    expect(canDrawResource('uimage2D')).toBe(false);
  });
});

describe('canReadBackTarget', () => {
  const array = { name: 'cache', elementType: 'float', length: 16 };

  it('holds for a tile', () => {
    expect(canReadBackTarget({ kind: 'tile', array, phase: 0, ordinal: 0 })).toBe(true);
  });

  it('holds for a shared array', () => {
    expect(canReadBackTarget({ kind: 'shared', array })).toBe(true);
  });

  it('holds for an image with no layer chosen', () => {
    expect(canReadBackTarget({ kind: 'image', name: 'first' })).toBe(true);
  });

  it.each([0, 2])('does not hold for an image of array layer %s', (layer) => {
    expect(canReadBackTarget({ kind: 'image', name: 'first', layer })).toBe(false);
  });

  it('does not hold for an image whose layers are drawn together', () => {
    expect(canReadBackTarget({ kind: 'image', name: 'first', layers: [0, 1] })).toBe(false);
  });

  it.each<ComputeTarget>([
    { kind: 'scatter', images: ['first'], ordinal: 0 },
    { kind: 'texel', images: ['first'] },
    { kind: 'element', buffer: 'data', texels: 4, firstTexel: 0 },
  ])('does not hold for a $kind target', (target) => {
    expect(canReadBackTarget(target)).toBe(false);
  });
});
