import { describe, expect, it } from 'vitest';
import './index';
import { liveTreeOfText } from '../../../r3f/liveSceneTree.testkit';
import { polygon2DSelectsOnClick } from './selectsOnClick';

function nodeOf(properties: string) {
  const text = `[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="Polygon2D" parent="."]\n${properties}\n`;
  return liveTreeOfText(text).at('Main/X')!.step.node;
}

describe('polygon2DSelectsOnClick', () => {
  it.each([
    ['inside the polygon', 'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 20, y: 20 }, true],
    [
      'in the rect but outside the polygon',
      'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)',
      { x: 80, y: 80 },
      false,
    ],
    [
      'moved by the offset',
      'polygon = PackedVector2Array(0, 0, 10, 0, 0, 10)\noffset = Vector2(100, 0)',
      { x: 102, y: 2 },
      true,
    ],
    [
      'outline without the internal vertices',
      'polygon = PackedVector2Array(0, 0, 10, 0, 10, 10, 0, 10)\ninternal_vertex_count = 1',
      { x: 2, y: 8 },
      false,
    ],
    ['no polygon', '', { x: 0, y: 0 }, false],
  ] as const)('%s', (_case, props, point, selects) => {
    expect(polygon2DSelectsOnClick(nodeOf(props), point)).toBe(selects);
  });
});
