import { describe, expect, it } from 'vitest';
import { TILE_TRANSFORM_FLIP_H, TILE_TRANSFORM_TRANSPOSE } from '../../godot/scene/tileSet';
import type { DrawableCell } from '../../resources/tileset/drawableCell';
import { defaultTileData, type AtlasSourceModel, type TileGrid } from '../../resources/tileset/types';
import { tileFrameRegions, tileRectCommands } from './tileCommands';

const GRID: TileGrid = { shape: 0, layout: 0, offsetAxis: 0, tileSize: { x: 16, y: 16 } };
const TILE = { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map() };

function sourceOf(usesTexturePadding = false): AtlasSourceModel {
  return {
    texture: null,
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: 16, y: 16 },
    usesTexturePadding,
    tiles: new Map([['1:0', TILE]]),
  };
}

function cellAt(x: number, alternativeId = 0, source = sourceOf()): DrawableCell {
  const tileData = { ...defaultTileData(), modulate: { r: 1, g: 0.5, b: 1, a: 1 } };
  return {
    coords: { x, y: 0 },
    sourceId: 0,
    atlasCoords: { x: 1, y: 0 },
    alternativeId,
    source,
    tile: TILE,
    tileData,
  };
}

/** The rect of a 16 px tile centred on cell 1 of a 16 px grid, grown by Godot's `FP_ADJUST` of 0.00001. */
const CENTRED = { x: 16 - 0.000005, y: -0.000005, w: 16.00001, h: 16.00001 };

const rounded = (rect: { x: number; y: number; w: number; h: number }) =>
  Object.values(rect).map((value) => Number(value.toFixed(6)));

const ITEM_ORIGIN = { x: 0, y: 0 };

const drawn = (cell: DrawableCell, usesUvClipping = false, itemOrigin = ITEM_ORIGIN) => {
  const [command] = tileRectCommands([cell], { ...GRID, usesUvClipping }, itemOrigin);
  if (command?.kind !== 'rect') throw new Error(`expected a rect command, got ${command?.kind}`);
  return command;
};

describe('tileRectCommands', () => {
  it("centres the tile's region on its cell, with the tile's modulate", () => {
    const { region, modulate } = drawn(cellAt(1));

    expect([rounded(region.rect), region.source, modulate]).toEqual([
      rounded(CENTRED),
      { x: 16, y: 0, w: 16, h: 16 },
      { r: 1, g: 0.5, b: 1, a: 1 },
    ]);
  });

  it("places the rect in the pixels of the tile's canvas item, from its origin", () => {
    const { rect } = drawn(cellAt(1), false, { x: 8, y: 8 }).region;

    expect(rounded(rect)).toEqual(rounded({ ...CENTRED, x: CENTRED.x - 8, y: CENTRED.y - 8 }));
  });

  it('flips by a negative width, keeping the rect on its cell', () => {
    const { rect } = drawn(cellAt(1, TILE_TRANSFORM_FLIP_H)).region;

    expect(rounded(rect)).toEqual(rounded({ ...CENTRED, w: -CENTRED.w }));
  });

  it('marks a transposed cell for the rect to swap its axes', () => {
    expect(drawn(cellAt(1, TILE_TRANSFORM_TRANSPOSE)).region.transpose).toBe(true);
  });

  it("reads a padded source's region one texel into its padded cell", () => {
    expect(drawn(cellAt(1, 0, sourceOf(true))).region.source).toEqual({ x: 19, y: 1, w: 16, h: 16 });
  });

  it("clips the UV to the region with the TileSet's uv_clipping", () => {
    expect(drawn(cellAt(1), true).region.clipUv).toBe(true);
  });
});

describe('tileFrameRegions', () => {
  function animated(usesTexturePadding = false) {
    const cell = cellAt(1, 0, sourceOf(usesTexturePadding));
    const animation = { columns: 2, separation: { x: 1, y: 0 }, speed: 1, mode: 0, durations: [1, 1, 1] };
    cell.tile = { ...cell.tile, animation };
    return cell;
  }

  it('shares unplaced regions with the same sources that a static cell samples', () => {
    const cell = animated();
    const regions = tileFrameRegions(cell, drawn(cell).region);
    const other = { ...cell, coords: { x: 7, y: 3 } };
    expect(tileFrameRegions(other, drawn(other).region)).toBe(regions);
    expect(regions.map((frame) => frame?.source)).toEqual([
      { x: 16, y: 0, w: 16, h: 16 },
      { x: 48, y: 0, w: 16, h: 16 },
      { x: 16, y: 16, w: 16, h: 16 },
    ]);
    expect(regions[2]!.rect).toEqual({ x: 0, y: 0, w: CENTRED.w, h: CENTRED.h });
  });

  it('steps between padded cells with animation separation', () => {
    const cell = animated(true);
    const regions = tileFrameRegions(cell, drawn(cell).region);
    expect(regions[1]!.source).toEqual({ x: 55, y: 1, w: 16, h: 16 });
    expect(regions[2]!.source).toEqual({ x: 19, y: 19, w: 16, h: 16 });
  });

  const crop = () => ({
    cell: { x: 4, y: 4, w: 64, h: 32 },
    sheetSize: { width: 128, height: 128 },
    region: { x: 52, y: 0, w: 12, h: 16 },
    filterClip: true,
  });

  it('shares the frame regions across quadrants that read the same AtlasTexture crop', () => {
    const cell = animated();
    const other = { ...cell, coords: { x: 32, y: 16 } };
    const frames = tileFrameRegions(cell, drawn(cell).region, crop());
    expect(tileFrameRegions(other, drawn(other).region, crop())).toBe(frames);
  });

  it('moves the visible source when the atlas cell moves on the sheet', () => {
    const cell = animated();
    const { region } = drawn(cell);
    const moved = crop();
    moved.cell.x += 8;
    expect(tileFrameRegions(cell, region, crop())[1]!.source.x).toBe(56);
    expect(tileFrameRegions(cell, region, moved)[1]!.source.x).toBe(64);
  });

  it('clips the new region without changing the frames a previous draw still holds', () => {
    const cell = animated();
    const { region } = drawn(cell);
    const held = tileFrameRegions(cell, region, crop());
    const moved = crop();
    moved.region.x = 16;
    const next = tileFrameRegions(cell, region, moved);
    expect(next[0]!.source.x).toBe(20);
    expect(next[1]).toBeNull();
    expect(held[0]).toBeNull();
    expect(held[1]!.source.x).toBe(56);
  });

  it('uses the filter clip of the current crop on each visible frame', () => {
    const cell = animated();
    const { region } = drawn(cell);
    expect(tileFrameRegions(cell, region, crop())[1]!.clipUv).toBe(true);
    expect(tileFrameRegions(cell, region, { ...crop(), filterClip: false })[1]!.clipUv).toBe(false);
  });

  it('keeps the offset of a partial crop even when the opening frame is outside it', () => {
    const cell = animated();
    const regions = tileFrameRegions(cell, drawn(cell).region, crop());
    expect(regions[0]).toBeNull();
    expect(regions[1]!.source).toEqual({ x: 56, y: 4, w: 12, h: 16 });
    expect(regions[1]!.rect.x).toBeCloseTo(4);
    expect(regions[2]).toBeNull();
  });
});
