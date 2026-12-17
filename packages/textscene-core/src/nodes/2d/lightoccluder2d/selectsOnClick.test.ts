import { describe, expect, it } from 'vitest';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { lightOccluder2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

const occluder = (closed: boolean) =>
  `[sub_resource type="OccluderPolygon2D" id="o"]\nclosed = ${closed}\npolygon = PackedVector2Array(0, 0, 100, 0, 100, 100)\n`;

describe('lightOccluder2DSelectsOnClick', () => {
  it.each([
    ['inside a closed polygon', true, { x: 80, y: 20 }, true],
    ['outside a closed polygon', true, { x: 20, y: 80 }, false],
    ['within half the grab width and the tolerance of an open line', false, { x: 50, y: 12 }, true],
    ['past half the grab width and the tolerance', false, { x: 50, y: 12.5 }, false],
    ['no closing segment on an open line', false, { x: 50, y: 50 }, false],
  ])('%s', (_case, closed, point, isSelected) => {
    const item = clickedItemOfText('LightOccluder2D', 'occluder = SubResource("o")', {
      subResources: occluder(closed),
    });
    expect(lightOccluder2DSelectsOnClick(item, point, TOLERANCE)).toBe(isSelected);
  });

  it('refuses a node with no occluder', () => {
    expect(
      lightOccluder2DSelectsOnClick(clickedItemOfText('LightOccluder2D', ''), { x: 0, y: 0 }, TOLERANCE)
    ).toBe(false);
  });
});
