import { describe, expect, it } from 'vitest';
import './index';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { line2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

describe('line2DSelectsOnClick', () => {
  it.each([
    [
      'within half the width and the tolerance',
      'points = PackedVector2Array(0, 0, 100, 0)\nwidth = 10.0',
      { x: 50, y: 13 },
      true,
    ],
    [
      'past half the width and the tolerance',
      'points = PackedVector2Array(0, 0, 100, 0)\nwidth = 10.0',
      { x: 50, y: 13.5 },
      false,
    ],
    [
      'on the closing segment of a closed line',
      'points = PackedVector2Array(0, 0, 100, 0, 100, 100)\nclosed = true\nwidth = 2.0',
      { x: 50, y: 50 },
      true,
    ],
    [
      'no closing segment on an open line',
      'points = PackedVector2Array(0, 0, 100, 0, 100, 100)\nwidth = 2.0',
      { x: 50, y: 50 },
      false,
    ],
    ['no segment for a single point', 'points = PackedVector2Array(0, 0)', { x: 0, y: 0 }, false],
  ] as const)('%s', (_case, props, point, selects) => {
    expect(line2DSelectsOnClick(clickedItemOfText('Line2D', props), point, TOLERANCE)).toBe(selects);
  });
});
