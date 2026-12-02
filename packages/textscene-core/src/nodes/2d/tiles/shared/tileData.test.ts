/** Tests the tile-data decoders for `tile_map_data` and the legacy `tile_data`. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { decodeLegacyTileData, decodeTileMapData } from './tileData';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe('decodeTileMapData', () => {
  it('decodes a single cell from the comma-separated byte form', () => {
    // header(0,0) + cell x=9, y=11, source=2, atlas=(1,0), alternative=5
    const value = 'PackedByteArray(0, 0, 9, 0, 11, 0, 2, 0, 1, 0, 0, 0, 5, 0)';
    expect(decodeTileMapData(value)).toEqual([
      {
        coords: { x: 9, y: 11 },
        sourceId: 2,
        atlasCoords: { x: 1, y: 0 },
        alternativeId: 5,
      },
    ]);
  });

  it('decodes multiple cells including negative coordinates (signed int16)', () => {
    // x=-1 → 255,255; y=-2 → 254,255
    const value =
      'PackedByteArray(0, 0, 255, 255, 254, 255, 0, 0, 3, 0, 2, 0, 0, 0, 5, 0, 6, 0, 1, 0, 0, 0, 0, 0, 7, 0)';
    expect(decodeTileMapData(value)).toEqual([
      { coords: { x: -1, y: -2 }, sourceId: 0, atlasCoords: { x: 3, y: 2 }, alternativeId: 0 },
      { coords: { x: 5, y: 6 }, sourceId: 1, atlasCoords: { x: 0, y: 0 }, alternativeId: 7 },
    ]);
  });

  it('decodes the base64 string form Godot 4.3+ writes', () => {
    // Same bytes as the single-cell example, base64-encoded.
    expect(decodeTileMapData('PackedByteArray("AAAJAAsAAgABAAAABQA=")')).toEqual([
      { coords: { x: 9, y: 11 }, sourceId: 2, atlasCoords: { x: 1, y: 0 }, alternativeId: 5 },
    ]);
  });

  // PACKED_BYTE_ARRAY converts from ARRAY (variant.cpp:772-778), so the setter
  // receives the same bytes.
  it('decodes the bare array spelling the slot converts', () => {
    expect(decodeTileMapData('[0, 0, 9, 0, 11, 0, 2, 0, 1, 0, 0, 0, 5, 0]')).toEqual([
      { coords: { x: 9, y: 11 }, sourceId: 2, atlasCoords: { x: 1, y: 0 }, alternativeId: 5 },
    ]);
  });

  // `set_tile_map_data_from_array` clears the layer on empty data
  // (tile_map_layer.cpp:3216-3218), before the header check.
  it.each(['PackedByteArray()', 'PackedByteArray("")', '[]'])(
    'decodes the empty %s to no cells, silently',
    (value) => {
      expect(decodeTileMapData(value)).toEqual([]);
      expect(warnSpy).not.toHaveBeenCalled();
    }
  );

  it('returns null and warns on corrupt data (truncated record, bad numbers, bad base64, unknown version)', () => {
    // 2-byte header + 13 bytes: not a whole 12-byte record.
    expect(decodeTileMapData(`PackedByteArray(${new Array(15).fill(0).join(', ')})`)).toBeNull();
    expect(decodeTileMapData('PackedByteArray(0, 0, nope, 0)')).toBeNull();
    expect(decodeTileMapData('PackedByteArray("not base64!!!")')).toBeNull();
    // Unknown format version in the header (only version 0 exists today).
    expect(decodeTileMapData('PackedByteArray(7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)')).toBeNull();
    expect(warnSpy.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});

describe('decodeLegacyTileData (TileMap layer_N/tile_data, TSCN format = 2)', () => {
  it('decodes int32 triplets — same 12-byte record as tile_map_data, no header', () => {
    // Real cells from the 4.2-era isometric dungeon: -917493 packs (x=11, y=-14).
    expect(decodeLegacyTileData('PackedInt32Array(-917493, 0, 0, 0, 2, 65536)', 2)).toEqual([
      { coords: { x: 11, y: -14 }, sourceId: 0, atlasCoords: { x: 0, y: 0 }, alternativeId: 0 },
      { coords: { x: 0, y: 0 }, sourceId: 2, atlasCoords: { x: 0, y: 0 }, alternativeId: 1 },
    ]);
  });

  it('returns null and warns on Godot-3-era formats and corrupt data', () => {
    // Formats 0/1 (TILE_MAP_DATA_FORMAT_1/2) need the Godot 3 mapping, out of scope.
    expect(decodeLegacyTileData('PackedInt32Array(0, 0)', 1)).toBeNull();
    // Not a whole number of triplets.
    expect(decodeLegacyTileData('PackedInt32Array(0, 0, 0, 1)', 2)).toBeNull();
    expect(decodeLegacyTileData('PackedInt32Array(0, nope, 0)', 2)).toBeNull();
    expect(warnSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('keeps decoding a body Godot loads, however the ints are spelled', () => {
    // An empty body is an empty layer, not corrupt data.
    expect(decodeLegacyTileData('PackedInt32Array()', 2)).toEqual([]);

    // `_parse_construct<int32_t>` (variant_parser.cpp:1428-1430) takes any
    // number token and narrows it, so Godot opens all three. `parseInt` would
    // read `2e3` as 2.
    expect(decodeLegacyTileData('PackedInt32Array(2e3, 0, 0)', 2)).toEqual([
      { coords: { x: 2000, y: 0 }, sourceId: 0, atlasCoords: { x: 0, y: 0 }, alternativeId: 0 },
    ]);
    // Truncation toward zero, matching the C++ conversion.
    expect(decodeLegacyTileData('PackedInt32Array(1e-3, 0, 0)', 2)).toEqual([
      { coords: { x: 0, y: 0 }, sourceId: 0, atlasCoords: { x: 0, y: 0 }, alternativeId: 0 },
    ]);
    // A non-finite narrows at parse to an architecture-specific sentinel, so only
    // its cell is unknowable. It is the only cell here, so the layer decodes to
    // no cells, never to an unplaced cell or a null that voids the layer.
    for (const spelling of ['inf', '-inf', 'inf_neg', 'nan']) {
      expect(decodeLegacyTileData(`PackedInt32Array(${spelling}, 0, 0)`, 2)).toEqual([]);
    }
  });
});

describe('an element no int32 slot can hold', () => {
  it('drops that cell and keeps the rest of the layer', () => {
    // One legal-but-unstorable element voided the whole layer, so a file Godot
    // opens rendered zero cells instead of all-but-one.
    const cells = decodeLegacyTileData('PackedInt32Array(inf, 0, 0, 0, 2, 65536)', 2);

    expect(cells).toHaveLength(1);
    expect(cells?.[0]).toMatchObject({ sourceId: 2 });
  });

  it('still refuses a body the tokenizer cannot read at all', () => {
    expect(decodeLegacyTileData('PackedInt32Array(nope, 0, 0)', 2)).toBeNull();
  });
});
