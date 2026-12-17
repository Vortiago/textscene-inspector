import { describe, expect, it } from 'vitest';
import './index';
import { liveTreeOfText } from '../../../r3f/liveSceneTree.testkit';
import { line2DSelectsOnClick } from './selectsOnClick';

const TOLERANCE = 8;

function nodeOf(properties: string) {
  const text = `[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="Line2D" parent="."]\n${properties}\n`;
  return liveTreeOfText(text).at('Main/X')!.step.node;
}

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
    expect(line2DSelectsOnClick(nodeOf(props), point, TOLERANCE)).toBe(selects);
  });
});
