import { describe, expect, it } from 'vitest';
import '../../../nodes/base/node2d/index';
import '../../../nodes/base/node2d/index.r3f';
import '../../../nodes/2d/ui/subviewportcontainer/index';
import '../../../nodes/2d/ui/subviewportcontainer/index.r3f';
import '../../../nodes/viewport/subviewport/index';
import '../../../nodes/viewport/subviewport/index.r3f';
import { liveTreeOfText } from '../../liveSceneTree.testkit';
import { NO_PATCHES } from '../../nodePatch';
import type { Rect2 } from '../../../godot/math/rect2';
import { sameMarker, selectionMarkerOf, type SelectionMarker2D } from './selectionMarker2D';

const HEADER = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n';

function marker(body: string, rects: Record<string, Rect2>, path: string) {
  const reads = { editRectOf: (at: string) => rects[at], windowFrameOf: () => undefined };
  return selectionMarkerOf(liveTreeOfText(HEADER + body), NO_PATCHES, reads, path);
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

  it('greys the box of an item whose lock is set to false, as the meta is present', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nmetadata/_edit_lock_ = false\n';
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

  it('draws nothing for an item in a SubViewport no container shows', () => {
    const body =
      '[node name="V" type="SubViewport" parent="."]\n\n[node name="A" type="Node2D" parent="V"]\n';
    expect(marker(body, { 'Main/V/A': BOX }, 'Main/V/A')).toBeNull();
  });

  it('places the marker of an item in a shown SubViewport through its container', () => {
    const body =
      '[node name="C" type="SubViewportContainer" parent="."]\noffset_left = 100.0\noffset_top = 100.0\n\n' +
      '[node name="V" type="SubViewport" parent="C"]\n\n' +
      '[node name="A" type="Node2D" parent="C/V"]\nposition = Vector2(30, 40)\n';
    expect(marker(body, {}, 'Main/C/V/A')).toMatchObject({ kind: 'position', origin: { x: 130, y: 140 } });
  });

  it('draws nothing for a node that is no canvas item', () => {
    const body = '[node name="N" type="Node" parent="."]\n';
    expect(marker(body, {}, 'Main/N')).toBeNull();
  });

  it('draws nothing for a path the tree lacks', () => {
    expect(marker('', {}, 'Main/Missing')).toBeNull();
  });
});

describe('sameMarker', () => {
  const box = (x: number, isLocked = false): SelectionMarker2D => ({
    kind: 'box',
    corners: [
      { x, y: 0 },
      { x: x + 1, y: 0 },
    ],
    isLocked,
  });
  const position = (angle: number): SelectionMarker2D => ({
    kind: 'position',
    origin: { x: 1, y: 2 },
    angle,
  });

  it('holds two boxes with the same corners the same', () => {
    expect(sameMarker(box(0), box(0))).toBe(true);
  });

  it('tells a moved corner apart', () => {
    expect(sameMarker(box(0), box(1))).toBe(false);
  });

  it('tells a locked box apart', () => {
    expect(sameMarker(box(0), box(0, true))).toBe(false);
  });

  it('tells a turned position icon apart', () => {
    expect(sameMarker(position(0), position(1))).toBe(false);
  });

  it('holds null the same only as null', () => {
    expect(sameMarker(null, null)).toBe(true);
    expect(sameMarker(null, box(0))).toBe(false);
  });

  it('tells a box from a position icon', () => {
    expect(sameMarker(box(0), position(0))).toBe(false);
  });
});
