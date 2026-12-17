import { describe, expect, it } from 'vitest';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { path2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

const curve = (points: string) =>
  `[sub_resource type="Curve2D" id="c"]\n_data = {\n"points": PackedVector2Array(${points})\n}\n`;

const STRAIGHT = '0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0';
// One span from (0, 0) to (100, 0) whose handles bow it up to y = -75 at its middle.
const BOWED = '0, 0, 0, -100, 0, 0, 0, -100, 0, 0, 100, 0';

describe('path2DSelectsOnClick', () => {
  it.each([
    ['within the tolerance of a straight span', STRAIGHT, { x: 50, y: 8 }, true],
    ['past the tolerance of a straight span', STRAIGHT, { x: 50, y: 8.5 }, false],
    ['on the bow of a curved span', BOWED, { x: 50, y: -75 }, true],
    ['on the chord of a curved span', BOWED, { x: 50, y: 0 }, false],
  ])('%s', (_case, points, point, isSelected) => {
    const item = clickedItemOfText('Path2D', 'curve = SubResource("c")', { subResources: curve(points) });
    expect(path2DSelectsOnClick(item, point, TOLERANCE)).toBe(isSelected);
  });

  it('refuses a node with no curve', () => {
    expect(path2DSelectsOnClick(clickedItemOfText('Path2D', ''), { x: 0, y: 0 }, TOLERANCE)).toBe(false);
  });
});
