/**
 * Godot's padded atlas layout: each tile at its atlas coordinates on a grid of cells one texel wider
 * on each side than the texture region (`tile_set.cpp:5333-5345`, `:5638`).
 */
import { describe, expect, it } from 'vitest';
import type { ImagePixels } from '../formats/image/imagePixels';
import {
  atlasGridSize,
  paddedAtlasLayout,
  paddedAtlasPixels,
  paddedAtlasSize,
  paddedTileRegion,
  sameLayout,
  type AtlasPixels,
} from './paddedAtlas';
import type { AtlasSourceModel } from './types';

const source = {
  textureRegionSize: { x: 16, y: 16 },
};

describe('paddedTileRegion', () => {
  it('places a tile one texel inside its padded cell', () => {
    const region = paddedTileRegion(source, { x: 1, y: 0 }, { width: 16, height: 16 });
    expect(region).toEqual({ x: 19, y: 1, width: 16, height: 16 });
  });

  it("keeps a large tile's own region size (edge case)", () => {
    const region = paddedTileRegion(source, { x: 0, y: 1 }, { width: 32, height: 16 });
    expect(region).toEqual({ x: 1, y: 19, width: 32, height: 16 });
  });
});

describe('atlasGridSize', () => {
  const textureSize = { width: 20, height: 14 };

  it('counts the cells that fit after the margins, with separation between them', () => {
    const grid = atlasGridSize(
      { margins: { x: 2, y: 1 }, separation: { x: 1, y: 1 }, textureRegionSize: { x: 4, y: 4 } },
      textureSize
    );
    expect(grid).toEqual({ x: 3, y: 2 });
  });

  it('is empty for a region size of 0', () => {
    const grid = atlasGridSize(
      { margins: { x: 0, y: 0 }, separation: { x: 0, y: 0 }, textureRegionSize: { x: 0, y: 4 } },
      textureSize
    );
    expect(grid).toEqual({ x: 0, y: 0 });
  });

  it('is empty when the texture is smaller than one region', () => {
    const grid = atlasGridSize(
      { margins: { x: 0, y: 0 }, separation: { x: 0, y: 0 }, textureRegionSize: { x: 32, y: 4 } },
      textureSize
    );
    expect(grid).toEqual({ x: 0, y: 0 });
  });
});

describe('paddedAtlasSize', () => {
  const textureSize = { width: 20, height: 14 };

  it('gives each cell of the grid its region and one texel on each side', () => {
    const size = paddedAtlasSize(
      { margins: { x: 2, y: 1 }, separation: { x: 1, y: 1 }, textureRegionSize: { x: 4, y: 4 } },
      textureSize
    );
    expect(size).toEqual({ width: 18, height: 12 });
  });

  it('is empty for a texture smaller than one region', () => {
    const size = paddedAtlasSize(
      { margins: { x: 0, y: 0 }, separation: { x: 0, y: 0 }, textureRegionSize: { x: 32, y: 4 } },
      textureSize
    );
    expect(size).toEqual({ width: 0, height: 0 });
  });
});

/** An image whose red channel holds `values` row by row, with full alpha. */
function redImage(width: number, values: number[]): ImagePixels {
  const data = new Uint8Array(values.length * 4);
  values.forEach((value, i) => data.set([value, 0, 0, 255], i * 4));
  return { width, height: values.length / width, data };
}

function redRows(image: AtlasPixels): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < image.height; y++) {
    rows.push(Array.from({ length: image.width }, (_, x) => image.data[(y * image.width + x) * 4]!));
  }
  return rows;
}

function atlasOf(tiles: Array<[string, { x: number; y: number }]>, regionSize: number): AtlasSourceModel {
  return {
    texture: null,
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: regionSize, y: regionSize },
    usesTexturePadding: true,
    tiles: new Map(tiles.map(([key, sizeInAtlas]) => [key, { sizeInAtlas, alternatives: new Map() }])),
  };
}

/** The padded copy of an image that gives the grid its own size, as a diffuse does. */
function paddedCopy(image: AtlasPixels, source: AtlasSourceModel): AtlasPixels {
  return paddedAtlasPixels(image, paddedAtlasLayout(source, image));
}

describe('paddedAtlasPixels', () => {
  const twoByOne = redImage(4, [1, 2, 5, 6, 3, 4, 7, 8]);

  it('repeats a tile edge texels on each side and corner', () => {
    const padded = paddedCopy(twoByOne, atlasOf([['0:0', { x: 1, y: 1 }]], 2));
    expect(redRows(padded).map((row) => row.slice(0, 4))).toEqual([
      [1, 1, 2, 2],
      [1, 1, 2, 2],
      [3, 3, 4, 4],
      [3, 3, 4, 4],
    ]);
  });

  it('sizes the image to the grid of padded cells', () => {
    const padded = paddedCopy(twoByOne, atlasOf([['0:0', { x: 1, y: 1 }]], 2));
    expect([padded.width, padded.height]).toEqual([8, 4]);
  });

  it('places the second tile in its own cell', () => {
    const padded = paddedCopy(twoByOne, atlasOf([['1:0', { x: 1, y: 1 }]], 2));
    expect(redRows(padded).map((row) => row.slice(4))).toEqual([
      [5, 5, 6, 6],
      [5, 5, 6, 6],
      [7, 7, 8, 8],
      [7, 7, 8, 8],
    ]);
  });

  it('leaves the cell of a missing tile zero', () => {
    const padded = paddedCopy(twoByOne, atlasOf([['0:0', { x: 1, y: 1 }]], 2));
    expect(redRows(padded).map((row) => row.slice(4))).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ]);
  });

  it('starts every texel zero', () => {
    const padded = paddedCopy(twoByOne, atlasOf([], 2));
    expect(padded.data.every((byte) => byte === 0)).toBe(true);
  });

  it('keeps half-float bits in their own type, as Godot pads an image in its own format', () => {
    const halfFloats = {
      width: 2,
      height: 1,
      data: new Uint16Array([0x4000, 0, 0, 0x3c00, 0x4200, 0, 0, 0x3c00]),
    };
    const tiles = atlasOf(
      [
        ['0:0', { x: 1, y: 1 }],
        ['1:0', { x: 1, y: 1 }],
      ],
      1
    );
    const padded = paddedCopy(halfFloats, tiles);
    expect([padded.data instanceof Uint16Array, redRows(padded)[1]]).toEqual([
      true,
      [0x4000, 0x4000, 0x4000, 0x4200, 0x4200, 0x4200],
    ]);
  });

  it('clips a region that runs past the source image as blit_rect does', () => {
    const narrow = redImage(3, [1, 2, 3, 4, 5, 6]);
    const padded = paddedCopy(narrow, atlasOf([['0:0', { x: 2, y: 1 }]], 2));
    expect(redRows(padded)).toEqual([
      [1, 1, 2, 3],
      [1, 1, 2, 3],
      [4, 4, 5, 6],
      [4, 4, 5, 6],
    ]);
  });
});

// tile_set.cpp:5637
describe('paddedAtlasPixels of a map with another size than the diffuse', () => {
  const source = atlasOf(
    [
      ['0:0', { x: 1, y: 1 }],
      ['1:0', { x: 1, y: 1 }],
    ],
    2
  );
  const layout = paddedAtlasLayout(source, { width: 4, height: 2 });

  it('keeps the grid of the diffuse for a smaller map, whose missing texels stay zero', () => {
    const padded = paddedAtlasPixels(redImage(2, [1, 2]), layout);

    expect(redRows(padded)).toEqual([
      [1, 1, 2, 2, 0, 0, 0, 0],
      [1, 1, 2, 2, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it('keeps the grid of the diffuse for a larger map, whose further texels no tile reads', () => {
    const row = [1, 2, 3, 4, 5, 6];
    const padded = paddedAtlasPixels(redImage(6, [...row, ...row, ...row]), layout);

    expect(redRows(padded)).toEqual(Array(4).fill([1, 1, 2, 2, 3, 3, 4, 4]));
  });
});

describe('paddedAtlasLayout', () => {
  it("keeps the grid, the texture's size and each tile's size in the atlas", () => {
    const layout = paddedAtlasLayout(atlasOf([['1:0', { x: 2, y: 1 }]], 8), { width: 32, height: 16 });

    expect(layout).toEqual({
      margins: { x: 0, y: 0 },
      separation: { x: 0, y: 0 },
      textureRegionSize: { x: 8, y: 8 },
      textureSize: { width: 32, height: 16 },
      tiles: new Map([['1:0', { sizeInAtlas: { x: 2, y: 1 } }]]),
    });
  });

  it("leaves out the tiles' alternatives, which the worker job does not read", () => {
    const layout = paddedAtlasLayout(atlasOf([['0:0', { x: 1, y: 1 }]], 8), { width: 8, height: 8 });

    expect(layout.tiles.get('0:0')).not.toHaveProperty('alternatives');
  });
});

describe('sameLayout', () => {
  const ONE = { x: 1, y: 1 };
  const atlas = atlasOf([['0:0', ONE]], 8);

  it('matches a source read again with the same grid and tiles', () => {
    expect(sameLayout(atlas, structuredClone(atlas))).toBe(true);
  });

  it.each([
    ['margins', { ...atlas, margins: ONE }],
    ['separation', { ...atlas, separation: ONE }],
    ['region size', atlasOf([['0:0', ONE]], 16)],
    ['size of a tile', atlasOf([['0:0', { x: 2, y: 1 }]], 8)],
    ['number of tiles', atlasOf([], 8)],
  ])('refuses another %s', (_, other) => {
    expect(sameLayout(atlas, other)).toBe(false);
  });

  it('refuses the same tiles in another order, as overlapping tiles overwrite texels', () => {
    const swapped = atlasOf(
      [
        ['1:0', ONE],
        ['0:0', ONE],
      ],
      8
    );
    expect(
      sameLayout(
        atlasOf(
          [
            ['0:0', ONE],
            ['1:0', ONE],
          ],
          8
        ),
        swapped
      )
    ).toBe(false);
  });
});
