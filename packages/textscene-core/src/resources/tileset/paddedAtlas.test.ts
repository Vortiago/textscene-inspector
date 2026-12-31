/**
 * Godot's padded atlas layout: each tile at its atlas coordinates on a grid of cells one texel wider
 * on each side than the texture region (`tile_set.cpp:5333-5345`, `:5638`).
 */
import { describe, expect, it } from 'vitest';
import type { ImagePixels } from '../formats/image/imagePixels';
import {
  atlasFrameCount,
  atlasGridSize,
  paddedAtlasLayout,
  paddedAtlasPixels,
  paddedAtlasSize,
  paddedTileRegion,
  sameLayout,
  type AtlasPixels,
} from './paddedAtlas';
import { defaultTileData, type AtlasSourceModel } from './types';

const source = {
  textureRegionSize: { x: 16, y: 16 },
};

describe('atlasFrameCount', () => {
  const grid = { x: 3, y: 2 };
  const start = { x: 0, y: 0 };
  const tile = { sizeInAtlas: { x: 1, y: 1 } };
  const layout = { columns: 3, separation: { x: 0, y: 0 } };

  it('counts one frame for a static tile', () => {
    expect(atlasFrameCount(tile, start, grid)).toBe(1);
  });

  it('accepts an animation that fills the grid', () => {
    const animation = { ...layout, speed: 1, mode: 0, durations: [1, 2, 3, 4, 5, 6] };
    expect(atlasFrameCount({ ...tile, animation, frameReservation: 'unchecked' }, start, grid)).toBe(6);
  });

  it('keeps an accepted reservation that no longer fits the grid', () => {
    expect(atlasFrameCount({ ...tile, animation: { ...layout, count: 7 } }, start, grid)).toBe(7);
  });

  it('checks the bounds of an uncertain reservation including its separation', () => {
    const animation = { ...layout, count: 3, separation: { x: 1, y: 0 } };
    expect(atlasFrameCount({ ...tile, animation, frameReservation: 'unchecked' }, start, grid)).toBe(1);
  });

  it('counts no frame when Godot refused the placement', () => {
    expect(atlasFrameCount({ ...tile, frameReservation: 'refused' }, start, grid)).toBe(0);
  });
});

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
    tiles: new Map(
      tiles.map(([key, sizeInAtlas]) => [key, { sizeInAtlas, animation: null, alternatives: new Map() }])
    ),
  };
}

/** The padded copy of an image that gives the grid its own size, as a diffuse does. */
function paddedCopy(image: AtlasPixels, source: AtlasSourceModel): AtlasPixels {
  return paddedAtlasPixels(image, paddedAtlasLayout(source, image));
}

describe('paddedAtlasPixels', () => {
  const twoByOne = redImage(4, [1, 2, 5, 6, 3, 4, 7, 8]);

  it('copies every frame with all four sides and corners, leaving the separation empty', () => {
    const atlas = atlasOf([['0:0', { x: 1, y: 1 }]], 2);
    atlas.tiles.get('0:0')!.animation = {
      columns: 2,
      separation: { x: 1, y: 1 },
      speed: 1,
      mode: 0,
      durations: [1, 2, 3, 4],
    };
    const pixels = redImage(
      6,
      Array.from({ length: 36 }, (_, i) => i + 1)
    );
    const layout = structuredClone(paddedAtlasLayout(atlas, pixels));
    const rows = redRows(paddedAtlasPixels(pixels, layout));
    const top = [1, 1, 2, 2, 0, 0, 0, 0, 5, 5, 6, 6];
    const bottom = [7, 7, 8, 8, 0, 0, 0, 0, 11, 11, 12, 12];
    const empty = Array(12).fill(0);
    const nextTop = [25, 25, 26, 26, 0, 0, 0, 0, 29, 29, 30, 30];
    const nextBottom = [31, 31, 32, 32, 0, 0, 0, 0, 35, 35, 36, 36];
    expect(rows).toEqual([
      top,
      top,
      bottom,
      bottom,
      empty,
      empty,
      empty,
      empty,
      nextTop,
      nextTop,
      nextBottom,
      nextBottom,
    ]);
  });

  it('steps over a multi-cell tile and includes the source separation inside each frame', () => {
    const atlas = atlasOf([['0:0', { x: 2, y: 1 }]], 1);
    atlas.separation = { x: 1, y: 0 };
    atlas.tiles.get('0:0')!.animation = {
      columns: 0,
      separation: { x: 0, y: 0 },
      speed: 1,
      mode: 0,
      durations: [1, 1],
    };
    const padded = paddedCopy(redImage(7, [1, 2, 3, 4, 5, 6, 7]), atlas);
    expect(redRows(padded)[1]).toEqual([1, 1, 2, 3, 3, 0, 5, 5, 6, 7, 7, 0]);
  });

  it('bounds a reservation made before the texture size was known', () => {
    const atlas = atlasOf([['0:0', { x: 1, y: 1 }]], 2);
    const durations: number[] = [];
    durations[999_999_999] = 1;
    atlas.tiles.get('0:0')!.frameReservation = 'unchecked';
    atlas.tiles.get('0:0')!.animation = {
      columns: 0,
      separation: { x: 0, y: 0 },
      speed: 1,
      mode: 0,
      durations,
    };
    expect(redRows(paddedCopy(twoByOne, atlas))[1]).toEqual([1, 1, 2, 2, 0, 0, 0, 0]);
  });

  it('copies no pixels for a refused tile even if its alternatives remain', () => {
    const atlas = atlasOf([['0:0', { x: 1, y: 1 }]], 2);
    atlas.tiles.get('0:0')!.frameReservation = 'refused';
    atlas.tiles.get('0:0')!.alternatives.set(0, defaultTileData());
    expect(paddedCopy(twoByOne, atlas).data.every((byte) => byte === 0)).toBe(true);
  });

  it('copies the frames that remain after a margin clips the last one', () => {
    const atlas = atlasOf([['0:0', { x: 1, y: 1 }]], 1);
    atlas.margins.x = 1;
    atlas.tiles.get('0:0')!.animation = {
      columns: 0,
      separation: { x: 0, y: 0 },
      speed: 1,
      mode: 0,
      durations: [1, 1, 1],
    };
    const padded = paddedCopy(redImage(3, [1, 2, 3]), atlas);
    expect(redRows(padded)[1]).toEqual([2, 2, 2, 3, 3, 3]);
  });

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

  it('writes no right edge past a tile that ends at the edge of the grid', () => {
    const atlas = atlasOf([['1:0', { x: 3, y: 1 }]], 3);
    const map = redImage(12, Array(12 * 3).fill(9));
    const rows = redRows(paddedAtlasPixels(map, paddedAtlasLayout(atlas, { width: 9, height: 3 })));
    expect(rows).toEqual(Array(5).fill([...Array(5).fill(0), ...Array(10).fill(9)]));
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

  function fourFrameGrid(frameSize: number, diffuseSize: number) {
    const atlas = atlasOf([['0:0', { x: frameSize, y: frameSize }]], 2);
    atlas.tiles.get('0:0')!.animation = {
      columns: 2,
      separation: { x: 0, y: 0 },
      speed: 1,
      mode: 0,
      durations: [1, 1, 1, 1],
    };
    return paddedAtlasLayout(atlas, { width: diffuseSize, height: diffuseSize });
  }

  it('leaves the missing sides and corners of clipped frames transparent', () => {
    const grid = fourFrameGrid(1, 4);
    const padded = paddedAtlasPixels(redImage(3, [1, 2, 3, 4, 5, 6, 7, 8, 9]), grid);
    const top = [1, 1, 2, 2, 3, 3, 0, 0];
    const middle = [4, 4, 5, 5, 6, 6, 0, 0];
    const bottom = [7, 7, 8, 8, 9, 9, 0, 0];
    const blank = Array(8).fill(0);
    const rows = [top, top, middle, middle, bottom, bottom, blank, blank];
    expect(Array.from(padded.data)).toEqual(rows.flat().flatMap((red) => [red, 0, 0, red === 0 ? 0 : 255]));
  });

  it('clips multi-cell frames at both edges of a smaller padded grid', () => {
    const grid = fourFrameGrid(2, 6);
    const map = redImage(
      8,
      Array.from({ length: 64 }, (_, index) => index + 1)
    );
    const texels = [1, 1, 2, 3, 4, 4, 0, 0, 5, 5, 6, 7];
    const rows = texels.map((y) => texels.map((x) => (x && y ? (y - 1) * map.width + x : 0)));
    expect(redRows(paddedAtlasPixels(map, grid))).toEqual(rows);
  });
});

describe('paddedAtlasLayout', () => {
  it('sends the frame arrangement to the worker without the playback settings', () => {
    const atlas = atlasOf([['1:0', { x: 1, y: 1 }]], 8);
    atlas.tiles.get('1:0')!.animation = {
      columns: 2,
      separation: { x: 2, y: 0 },
      speed: 3.5,
      mode: 1,
      durations: [1, 2, 0.5],
    };
    const layout = paddedAtlasLayout(atlas, { width: 40, height: 16 });
    expect(layout.tiles.get('1:0')!.animation).toEqual({
      columns: 2,
      separation: { x: 2, y: 0 },
      count: 3,
    });
  });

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

  it('compares the frame count of a live source and a worker copy without comparing playback timing', () => {
    const source = structuredClone(atlas);
    const animation = { columns: 2, separation: ONE, speed: 1, mode: 0, durations: [1, 2, 3] };
    source.tiles.get('0:0')!.animation = animation;
    const layout = paddedAtlasLayout(source, { width: 24, height: 24 });
    const edited = structuredClone(source);
    const playback = { ...animation, speed: 2, mode: 1, durations: [3, 2, 1] };
    edited.tiles.get('0:0')!.animation = playback;

    expect(sameLayout(source, edited)).toBe(true);
    expect(sameLayout(layout, edited)).toBe(true);
    playback.durations.pop();
    expect(sameLayout(source, edited)).toBe(false);
    expect(sameLayout(layout, edited)).toBe(false);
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
