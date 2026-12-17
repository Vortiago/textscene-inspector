import { describe, expect, it } from 'vitest';
import './index';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { navigationLink2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

describe('navigationLink2DSelectsOnClick', () => {
  it.each([
    [
      'near the link',
      'start_position = Vector2(0, 0)\nend_position = Vector2(100, 0)',
      { x: 50, y: 7 },
      true,
    ],
    [
      'at the tolerance',
      'start_position = Vector2(0, 0)\nend_position = Vector2(100, 0)',
      { x: 50, y: 8 },
      false,
    ],
    ['near the default ends at the origin', '', { x: 3, y: 0 }, true],
  ] as const)('%s', (_case, props, point, selects) => {
    expect(
      navigationLink2DSelectsOnClick(clickedItemOfText('NavigationLink2D', props), point, TOLERANCE)
    ).toBe(selects);
  });
});
