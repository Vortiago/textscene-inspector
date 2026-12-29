import { describe, expect, it } from 'vitest';
import { tileLayerOccluders } from './tileOccluders';
import { defaultTileData, type TileSetModel } from './types';
import { OccluderPolygon2DCullMode } from '../../godot/scene/lightOccluder2d';
import { TILE_TRANSFORM_FLIP_H, TILE_TRANSFORM_TRANSPOSE } from '../../godot/scene/tileSet';
import type { OccluderPolygon2DData } from '../shapes/occluderpolygon2d/types';

const TRIANGLE: OccluderPolygon2DData = {
  polygon: new Float32Array([1, 2, 3, 2, 3, 5]),
  isClosed: false,
  cullMode: OccluderPolygon2DCullMode.CLOCKWISE,
};

/** A square 10 px tileset whose tile (0, 0) has `TRIANGLE` on occlusion layers 0 and 1, with one layer. */
function model(): TileSetModel {
  const tileData = { ...defaultTileData(), occluders: [[TRIANGLE], [TRIANGLE]] };
  return {
    shape: 0,
    layout: 0,
    offsetAxis: 0,
    tileSize: { x: 10, y: 10 },
    usesUvClipping: false,
    occlusionLayers: [{ lightMask: 1, sdfCollision: true }],
    physicsLayerCount: 0,
    sceneSources: new Map(),
    sources: new Map([
      [
        0,
        {
          texture: null,
          margins: { x: 0, y: 0 },
          separation: { x: 0, y: 0 },
          textureRegionSize: { x: 10, y: 10 },
          usesTexturePadding: false,
          tiles: new Map([
            ['0:0', { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map([[0, tileData]]) }],
          ]),
        },
      ],
    ]),
  };
}

const cell = (x: number, alternativeId = 0) => ({
  coords: { x, y: 0 },
  sourceId: 0,
  atlasCoords: { x: 0, y: 0 },
  alternativeId,
});

describe('tileLayerOccluders', () => {
  it('places a tile’s polygon at its cell centre, keeping its closure and cull mode', () => {
    const [layer] = tileLayerOccluders(model(), [cell(1)]);
    expect(layer).toEqual([
      { polygon: new Float32Array([16, 7, 18, 7, 18, 10]), isClosed: false, cullMode: TRIANGLE.cullMode },
    ]);
  });

  it('casts nothing on a layer past the TileSet’s last occlusion layer', () => {
    expect(tileLayerOccluders(model(), [cell(0)])).toHaveLength(1);
  });

  it('transposes, then flips, and gives a transformed polygon Godot’s defaults (tile_set.cpp:6325-6340)', () => {
    const [layer] = tileLayerOccluders(model(), [cell(0, TILE_TRANSFORM_TRANSPOSE | TILE_TRANSFORM_FLIP_H)]);
    expect(layer).toEqual([
      {
        polygon: new Float32Array([3, 6, 3, 8, 0, 8]),
        isClosed: true,
        cullMode: OccluderPolygon2DCullMode.DISABLED,
      },
    ]);
  });

  it('casts nothing from a cell whose tile the source lacks', () => {
    expect(tileLayerOccluders(model(), [{ ...cell(0), atlasCoords: { x: 4, y: 4 } }])).toEqual([[]]);
  });
});
