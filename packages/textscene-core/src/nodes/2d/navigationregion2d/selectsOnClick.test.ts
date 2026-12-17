import { describe, expect, it } from 'vitest';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { navigationRegion2DSelectsOnClick } from './selectsOnClick';

const polygon = (outlines: string) =>
  `[sub_resource type="NavigationPolygon" id="n"]\noutlines = Array[PackedVector2Array]([${outlines}])\n`;

describe('navigationRegion2DSelectsOnClick', () => {
  it.each([
    ['inside an outline', 'PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 20, y: 20 }, true],
    ['outside every outline', 'PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 80, y: 80 }, false],
    [
      'inside the second outline',
      'PackedVector2Array(0, 0, 10, 0, 0, 10), PackedVector2Array(50, 50, 90, 50, 50, 90)',
      { x: 55, y: 55 },
      true,
    ],
    ['an outline of two points', 'PackedVector2Array(0, 0, 100, 100)', { x: 50, y: 50 }, false],
  ])('%s', (_case, outlines, point, isSelected) => {
    const item = clickedItemOfText('NavigationRegion2D', 'navigation_polygon = SubResource("n")', {
      subResources: polygon(outlines),
    });
    expect(navigationRegion2DSelectsOnClick(item, point)).toBe(isSelected);
  });

  it('refuses a node with no navigation polygon', () => {
    expect(
      navigationRegion2DSelectsOnClick(clickedItemOfText('NavigationRegion2D', ''), { x: 0, y: 0 })
    ).toBe(false);
  });
});
