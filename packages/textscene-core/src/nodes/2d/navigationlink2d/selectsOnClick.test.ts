import { describe, expect, it } from 'vitest';
import './index';
import { liveTreeOfText } from '../../../r3f/liveSceneTree.testkit';
import { navigationLink2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

function nodeOf(properties: string) {
  const text = `[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="NavigationLink2D" parent="."]\n${properties}\n`;
  return liveTreeOfText(text).at('Main/X')!.step.node;
}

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
    expect(navigationLink2DSelectsOnClick(nodeOf(props), point, TOLERANCE)).toBe(selects);
  });
});
