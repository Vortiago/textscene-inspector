import { describe, expect, it } from 'vitest';
import {
  TILE_TRANSFORM_FLIP_H,
  TILE_TRANSFORM_FLIP_V,
  TILE_TRANSFORM_TRANSPOSE,
} from '../../godot/scene/tileSet';
import { transformedTilePoint } from './transformedTilePoint';

describe('transformedTilePoint', () => {
  it.each([
    ['no bits', 0, { x: 3, y: 5 }],
    ['an authored alternative', 7, { x: 3, y: 5 }],
    ['a horizontal flip', TILE_TRANSFORM_FLIP_H, { x: -3, y: 5 }],
    ['a vertical flip', TILE_TRANSFORM_FLIP_V, { x: 3, y: -5 }],
    ['a transpose', TILE_TRANSFORM_TRANSPOSE, { x: 5, y: 3 }],
    [
      'a transpose, then a horizontal flip',
      TILE_TRANSFORM_TRANSPOSE | TILE_TRANSFORM_FLIP_H,
      { x: -5, y: 3 },
    ],
  ])('places the point under %s', (_name, alternativeId, placed) => {
    expect(transformedTilePoint({ x: 3, y: 5 }, alternativeId)).toEqual(placed);
  });
});
