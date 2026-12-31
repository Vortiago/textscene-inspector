import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { tileSetInScene } from './testing/readTileSet';

beforeEach(() => vi.spyOn(logger, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

function tileSet(tileSetData: Record<string, string>, atlas: Record<string, string> = {}) {
  return tileSetInScene(
    'SubResource("ts")',
    [
      {
        id: 'atlas',
        type: 'TileSetAtlasSource',
        data: { texture: 'ExtResource("2")', '0:0/0': '0', ...atlas },
      },
      { id: 'ts', type: 'TileSet', data: { 'sources/0': 'SubResource("atlas")', ...tileSetData } },
    ],
    [{ id: '2', type: 'Texture2D', path: 'res://tiles.png' }]
  )!;
}

describe('the physics layer count of a TileSet', () => {
  it.each([
    ['no layer', {}, 0],
    [
      'the highest index written',
      { 'physics_layer_2/collision_layer': '1', 'physics_layer_0/collision_layer': '1' },
      3,
    ],
    ['a mask above int32', { 'physics_layer_0/collision_mask': '4294967295' }, 1],
    ['a collision_priority', { 'physics_layer_0/collision_priority': '2.0' }, 1],
    ['a physics_material', { 'physics_layer_0/physics_material': 'null' }, 1],
    // tile_set.cpp:3864
    ['a collision_layer that is no int', { 'physics_layer_0/collision_layer': '1.0' }, 0],
    // tile_set.cpp:3878
    ['a collision_priority that is no float', { 'physics_layer_0/collision_priority': '1' }, 0],
    ['a negative index', { 'physics_layer_-1/collision_layer': '1' }, 0],
  ])('counts %s', (_name, properties, count) => {
    expect(tileSet(properties).physicsLayerCount).toBe(count);
  });
});

it('gives a collision polygon to the alternative that names it', () => {
  const { sources } = tileSet(
    {},
    { '0:0/1': '1', '0:0/1/physics_layer_0/polygon_0/points': 'PackedVector2Array(0, 0, 4, 0, 4, 4)' }
  );
  const { alternatives } = sources.get(0)!.tiles.get('0:0')!;
  expect(alternatives.get(0)!.collisionPolygons).toHaveLength(0);
  expect(alternatives.get(1)!.collisionPolygons).toHaveLength(1);
});
