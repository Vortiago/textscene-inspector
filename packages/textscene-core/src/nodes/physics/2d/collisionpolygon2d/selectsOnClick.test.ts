import { describe, expect, it } from 'vitest';
import './index';
import { liveTreeOfText } from '../../../../r3f/liveSceneTree.testkit';
import { collisionPolygon2DSelectsOnClick } from './selectsOnClick';

function nodeOf(properties: string) {
  const text = `[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="CollisionPolygon2D" parent="."]\n${properties}\n`;
  return liveTreeOfText(text).at('Main/X')!.step.node;
}

describe('collisionPolygon2DSelectsOnClick', () => {
  it.each([
    ['inside the polygon', 'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 20, y: 20 }, true],
    ['outside the polygon', 'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)', { x: 80, y: 80 }, false],
    ['no polygon', '', { x: 0, y: 0 }, false],
  ] as const)('%s', (_case, props, point, selects) => {
    expect(collisionPolygon2DSelectsOnClick(nodeOf(props), point)).toBe(selects);
  });
});
