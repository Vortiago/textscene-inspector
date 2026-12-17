import { describe, expect, it } from 'vitest';
import '../../../nodes/base/node2d/index';
import '../../../nodes/base/node2d/index.r3f';
import '../../../nodes/2d/polygon2d/index';
import '../../../nodes/2d/polygon2d/index.r3f';
import '../../../nodes/2d/line2d/index';
import '../../../nodes/2d/line2d/index.r3f';
import '../../../nodes/physics/2d/collisionpolygon2d/index';
import '../../../nodes/physics/2d/collisionpolygon2d/index.r3f';
import '../../../nodes/2d/navigationlink2d/index';
import '../../../nodes/2d/navigationlink2d/index.r3f';
import { liveTreeOfText } from '../../liveSceneTree.testkit';
import { NO_PATCHES } from '../../nodePatch';
import type { Rect2 } from '../../../godot/math/rect2';
import { canvasItemAt, isLocked, type PickReads } from './canvasItemPick';

const HEADER = '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n';

function pick(
  body: string,
  rects: Record<string, Rect2>,
  point: { x: number; y: number },
  { zoom = 1, editableOf = (path: string) => path as string | null } = {}
) {
  const reads: PickReads = { editRectOf: (path) => rects[path], editableOf };
  return canvasItemAt(liveTreeOfText(HEADER + body), NO_PATCHES, reads, { point, zoom });
}

const BOX = { x: -10, y: -10, w: 20, h: 20 };

describe('canvasItemAt', () => {
  it('picks the item whose edit rect holds the point', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    expect(pick(body, { 'Main/A': BOX }, { x: 105, y: 95 })).toBe('Main/A');
  });

  it('answers null for a point no item holds', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    expect(pick(body, { 'Main/A': BOX }, { x: 300, y: 300 })).toBeNull();
  });

  it('picks the later sibling where two overlap', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n\n' +
      '[node name="B" type="Node2D" parent="."]\nposition = Vector2(105, 100)\n';
    expect(pick(body, { 'Main/A': BOX, 'Main/B': BOX }, { x: 102, y: 100 })).toBe('Main/B');
  });

  it('picks the child before its parent', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n\n' +
      '[node name="C" type="Node2D" parent="A"]\n';
    expect(pick(body, { 'Main/A': BOX, 'Main/A/C': BOX }, { x: 100, y: 100 })).toBe('Main/A/C');
  });

  it('skips a hidden item and the items under it', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n\n' +
      '[node name="H" type="Node2D" parent="."]\nvisible = false\nposition = Vector2(100, 100)\n\n' +
      '[node name="C" type="Node2D" parent="H"]\n';
    expect(pick(body, { 'Main/A': BOX, 'Main/H': BOX, 'Main/H/C': BOX }, { x: 100, y: 100 })).toBe('Main/A');
  });

  it('picks an item with no rect within the grab distance of its origin', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    expect(pick(body, {}, { x: 107, y: 100 })).toBe('Main/A');
  });

  it('refuses an item with no rect past the grab distance', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    expect(pick(body, {}, { x: 108, y: 100 })).toBeNull();
  });

  it('shrinks the grab distance with the zoom', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    expect(pick(body, {}, { x: 105, y: 100 }, { zoom: 2 })).toBeNull();
  });

  it('measures the grab distance in the item scale', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\nscale = Vector2(4, 4)\n';
    expect(pick(body, {}, { x: 107, y: 100 })).toBe('Main/A');
  });

  it('places the rect through the item rotation', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\nrotation = 1.5707964\n';
    const tall = { x: 0, y: -2, w: 40, h: 4 };
    expect(pick(body, { 'Main/A': tall }, { x: 100, y: 130 })).toBe('Main/A');
  });

  it('skips a locked item for the one under it', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n\n' +
      '[node name="B" type="Node2D" parent="."]\nposition = Vector2(100, 100)\nmetadata/_edit_lock_ = true\n';
    expect(pick(body, { 'Main/A': BOX, 'Main/B': BOX }, { x: 100, y: 100 })).toBe('Main/A');
  });

  it('gives the click on a grouped child to the group', () => {
    const body =
      '[node name="G" type="Node2D" parent="."]\nmetadata/_edit_group_ = true\n\n' +
      '[node name="C" type="Node2D" parent="G"]\nposition = Vector2(100, 100)\n';
    expect(pick(body, { 'Main/G/C': BOX }, { x: 100, y: 100 })).toBe('Main/G');
  });

  it('gives a click inside an instance to the node the host can select', () => {
    const body = '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n';
    const editableOf = (path: string) => (path === 'Main/A' ? 'Main' : path);
    expect(pick(body, { 'Main/A': BOX }, { x: 100, y: 100 }, { editableOf })).toBe('Main');
  });

  it('refuses a point in a Polygon2D rect but outside its polygon', () => {
    const body =
      '[node name="P" type="Polygon2D" parent="."]\n' +
      'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)\n';
    expect(pick(body, { 'Main/P': { x: 0, y: 0, w: 100, h: 100 } }, { x: 80, y: 80 })).toBeNull();
  });

  it('picks a point inside a Polygon2D polygon', () => {
    const body =
      '[node name="P" type="Polygon2D" parent="."]\n' +
      'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)\n';
    expect(pick(body, { 'Main/P': { x: 0, y: 0, w: 100, h: 100 } }, { x: 20, y: 20 })).toBe('Main/P');
  });

  it('picks a Line2D within half its width and the grab distance', () => {
    const body =
      '[node name="L" type="Line2D" parent="."]\n' +
      'points = PackedVector2Array(0, 0, 100, 0)\nwidth = 10.0\n';
    expect(pick(body, { 'Main/L': { x: -10, y: -10, w: 120, h: 20 } }, { x: 50, y: 13 })).toBe('Main/L');
  });

  it('refuses a Line2D point past half its width and the grab distance', () => {
    const body =
      '[node name="L" type="Line2D" parent="."]\n' +
      'points = PackedVector2Array(0, 0, 100, 0)\nwidth = 10.0\n';
    expect(pick(body, { 'Main/L': { x: -10, y: -10, w: 120, h: 20 } }, { x: 50, y: 13.5 })).toBeNull();
  });

  // One row per `_edit_is_selected_on_click` override the pick reads off the node.
  it.each([
    [
      'Line2D closing segment',
      'Line2D',
      'points = PackedVector2Array(0, 0, 100, 0, 100, 100)\nclosed = true\nwidth = 2.0',
      { x: 50, y: 50 },
      true,
    ],
    [
      'open Line2D, no closing segment',
      'Line2D',
      'points = PackedVector2Array(0, 0, 100, 0, 100, 100)\nwidth = 2.0',
      { x: 50, y: 50 },
      false,
    ],
    [
      'Polygon2D offset',
      'Polygon2D',
      'polygon = PackedVector2Array(0, 0, 10, 0, 0, 10)\noffset = Vector2(100, 0)',
      { x: 102, y: 2 },
      true,
    ],
    [
      'Polygon2D internal vertices',
      'Polygon2D',
      'polygon = PackedVector2Array(0, 0, 10, 0, 10, 10, 0, 10)\ninternal_vertex_count = 1',
      { x: 2, y: 8 },
      false,
    ],
    [
      'CollisionPolygon2D inside',
      'CollisionPolygon2D',
      'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)',
      { x: 20, y: 20 },
      true,
    ],
    [
      'CollisionPolygon2D outside',
      'CollisionPolygon2D',
      'polygon = PackedVector2Array(0, 0, 100, 0, 0, 100)',
      { x: 80, y: 80 },
      false,
    ],
    [
      'NavigationLink2D near',
      'NavigationLink2D',
      'start_position = Vector2(0, 0)\nend_position = Vector2(100, 0)',
      { x: 50, y: 7 },
      true,
    ],
    [
      'NavigationLink2D at the tolerance',
      'NavigationLink2D',
      'start_position = Vector2(0, 0)\nend_position = Vector2(100, 0)',
      { x: 50, y: 8 },
      false,
    ],
  ])('%s', (_case, type, properties, point, isPicked) => {
    const body = `[node name="N" type="${type}" parent="."]\n${properties}\n`;
    const everywhere = { x: -1000, y: -1000, w: 2000, h: 2000 };
    expect(pick(body, { 'Main/N': everywhere }, point)).toBe(isPicked ? 'Main/N' : null);
  });
});

describe('isLocked', () => {
  const nodeWith = (meta: string) => liveTreeOfText(HEADER + meta).at('Main')!.step.node;

  it('reads the editor lock', () => {
    expect(isLocked(nodeWith('metadata/_edit_lock_ = true\n'))).toBe(true);
  });

  it('holds a node with no lock unlocked', () => {
    expect(isLocked(nodeWith(''))).toBe(false);
  });

  it('holds a lock set to false unlocked', () => {
    expect(isLocked(nodeWith('metadata/_edit_lock_ = false\n'))).toBe(false);
  });
});
