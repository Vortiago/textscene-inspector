import { describe, expect, it } from 'vitest';
import './index';
import { clickedItemOfText } from '../../../../r3f/editRect/selectsOnClick.testkit';
import { collisionPolygon2DSelectsOnClick } from './selectsOnClick';

describe('collisionPolygon2DSelectsOnClick', () => {
  it.each([
    ['inside the polygon', 'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 20, y: 20 }, true],
    ['outside the polygon', 'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 80, y: 80 }, false],
    ['no polygon', '', { x: 0, y: 0 }, false],
  ] as const)('%s', (_case, props, point, selects) => {
    expect(collisionPolygon2DSelectsOnClick(clickedItemOfText('CollisionPolygon2D', props), point)).toBe(
      selects
    );
  });
});
