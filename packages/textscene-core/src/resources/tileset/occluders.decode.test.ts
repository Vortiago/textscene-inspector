import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { tileSetInScene } from './testing/readTileSet';
import type { TscnExternalResource, TscnInternalResource } from '../../parser/types';

const EXTERNALS: TscnExternalResource[] = [{ id: '2', type: 'Texture2D', path: 'res://tiles.png' }];
const SQUARE = {
  id: 'square',
  type: 'OccluderPolygon2D',
  data: { polygon: 'PackedVector2Array(0, 0, 4, 0, 4, 4)' },
};
const OPEN = {
  id: 'open',
  type: 'OccluderPolygon2D',
  data: { closed: 'false', polygon: 'PackedVector2Array(0, 0, 2, 2)' },
};

beforeEach(() => vi.spyOn(logger, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

function tileSet(tileSetData: Record<string, string>, atlas: Record<string, string> = {}) {
  const internals: TscnInternalResource[] = [
    {
      id: 'atlas',
      type: 'TileSetAtlasSource',
      data: { texture: 'ExtResource("2")', '0:0/0': '0', ...atlas },
    },
    { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")', ...tileSetData } },
    SQUARE,
    OPEN,
  ];
  return tileSetInScene('SubResource("ts")', internals, EXTERNALS)!;
}

const occludersOf = (atlas: Record<string, string>) =>
  tileSet({}, atlas).sources.get(0)!.tiles.get('0:0')!.alternatives.get(0)!.occluders;

describe('a TileSet occlusion layer', () => {
  it('reads light_mask and sdf_collision at Godot’s defaults where unwritten (tile_set.h:321-324)', () => {
    expect(tileSet({ 'occlusion_layer_1/light_mask': '6' }).occlusionLayers).toEqual([
      { lightMask: 1, sdfCollision: false },
      { lightMask: 6, sdfCollision: false },
    ]);
  });

  it('turns sdf_collision on', () => {
    expect(tileSet({ 'occlusion_layer_0/sdf_collision': 'true' }).occlusionLayers).toEqual([
      { lightMask: 1, sdfCollision: true },
    ]);
  });

  it('makes no layer for a value of the wrong type (tile_set.cpp:3844)', () => {
    expect(tileSet({ 'occlusion_layer_0/light_mask': '"all"' }).occlusionLayers).toEqual([]);
  });

  it('makes no layer for an sdf_collision that is no bool (tile_set.cpp:3851)', () => {
    expect(tileSet({ 'occlusion_layer_0/sdf_collision': '1' }).occlusionLayers).toEqual([]);
  });
});

describe('a tile’s occluder polygons', () => {
  it('reads each polygon of each layer', () => {
    const occluders = occludersOf({
      '0:0/0/occlusion_layer_0/polygon_1/polygon': 'SubResource("open")',
      '0:0/0/occlusion_layer_1/polygon_0/polygon': 'SubResource("square")',
    });
    expect(occluders[0]).toEqual([null, expect.objectContaining({ isClosed: false })]);
    expect(occluders[1]).toEqual([expect.objectContaining({ isClosed: true })]);
  });

  it('reads the legacy occlusion_layer_N/polygon as polygon 0', () => {
    const occluders = occludersOf({ '0:0/0/occlusion_layer_0/polygon': 'SubResource("square")' });
    expect(occluders[0]).toHaveLength(1);
    expect(occluders[0]![0]!.polygon).toEqual(new Float32Array([0, 0, 4, 0, 4, 4]));
  });

  it('trims the polygons to polygons_count once the layer exists', () => {
    const occluders = occludersOf({
      '0:0/0/occlusion_layer_0/polygon_1/polygon': 'SubResource("open")',
      '0:0/0/occlusion_layer_0/polygons_count': '1',
    });
    expect(occluders[0]).toEqual([null]);
  });

  it('ignores a polygons_count of a negative layer', () => {
    const occluders = occludersOf({ '0:0/0/occlusion_layer_-1/polygons_count': '1' });
    expect(occluders).toEqual([]);
  });

  it('ignores a polygons_count that is no int (tile_set.cpp:6730)', () => {
    const occluders = occludersOf({
      '0:0/0/occlusion_layer_0/polygon_1/polygon': 'SubResource("open")',
      '0:0/0/occlusion_layer_0/polygons_count': '1.0',
    });
    expect(occluders[0]).toHaveLength(2);
  });

  it('gives no polygon for a reference that names nothing', () => {
    expect(occludersOf({ '0:0/0/occlusion_layer_0/polygon_0/polygon': 'SubResource("gone")' })[0]).toEqual([
      null,
    ]);
  });
});
