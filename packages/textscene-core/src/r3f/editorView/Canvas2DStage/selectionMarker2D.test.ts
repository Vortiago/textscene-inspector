import { describe, expect, it } from 'vitest';
import '../../../nodes/base/node2d/index';
import '../../../nodes/base/node2d/index.r3f';
import { liveTreeOfText } from '../../liveSceneTree.testkit';
import { NO_PATCHES } from '../../nodePatch';
import type { Rect2 } from '../../../godot/math/rect2';
import { selectionMarkerOf } from './selectionMarker2D';

const HEADER = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n';

function marker(body: string, rects: Record<string, Rect2>, path: string) {
  return selectionMarkerOf(liveTreeOfText(HEADER + body), NO_PATCHES, (at) => rects[at], path);
}

const BOX = { x: -10, y: -5, w: 20, h: 10 };

describe('selectionMarkerOf', () => {
  it('boxes an item with an edit rect along its global transform', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 50)\nscale = Vector2(2, 2)\n';
    expect(marker(body, { 'Main/A': BOX }, 'Main/A')).toEqual({
      kind: 'box',
      corners: [
        { x: 80, y: 40 },
        { x: 120, y: 40 },
        { x: 120, y: 60 },
        { x: 80, y: 60 },
      ],
      isLocked: false,
    });
  });

  it('marks the box of a locked item', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nmetadata/_edit_lock_ = true\n';
    expect(marker(body, { 'Main/A': BOX }, 'Main/A')).toMatchObject({ kind: 'box', isLocked: true });
  });

  it('puts the position marker at the origin of an item with no rect, turned with it', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(30, 40)\nrotation = 0.5\nscale = Vector2(3, 1)\n';
    const found = marker(body, {}, 'Main/A');
    expect(found).toMatchObject({ kind: 'position', origin: { x: 30, y: 40 } });
    expect(found?.kind === 'position' && found.angle).toBeCloseTo(0.5, 5);
  });

  it('draws nothing for a hidden item', () => {
    const body =
      '[node name="H" type="Node2D" parent="."]\nvisible = false\n\n[node name="A" type="Node2D" parent="H"]\n';
    expect(marker(body, { 'Main/H/A': BOX }, 'Main/H/A')).toBeNull();
  });

  it('draws nothing for a node that is no canvas item', () => {
    const body = '[node name="N" type="Node" parent="."]\n';
    expect(marker(body, {}, 'Main/N')).toBeNull();
  });

  it('draws nothing for a path the tree lacks', () => {
    expect(marker('', {}, 'Main/Missing')).toBeNull();
  });
});
