import { describe, expect, it } from 'vitest';
import '../../../nodes/base/node2d/index';
import '../../../nodes/base/node2d/index.r3f';
import '../../../nodes/windows/window/index';
import '../../../nodes/windows/window/index.r3f';
import '../../../nodes/2d/polygon2d/index';
import '../../../nodes/2d/polygon2d/index.r3f';
import '../../../nodes/2d/line2d/index';
import '../../../nodes/2d/line2d/index.r3f';
import '../../../nodes/physics/2d/collisionpolygon2d/index';
import '../../../nodes/physics/2d/collisionpolygon2d/index.r3f';
import '../../../nodes/2d/navigationlink2d/index';
import '../../../nodes/2d/navigationlink2d/index.r3f';
import '../../../nodes/physics/2d/collisionshape2d/index';
import '../../../nodes/physics/2d/collisionshape2d/index.r3f';
import '../../../nodes/2d/lightoccluder2d/index';
import '../../../nodes/2d/lightoccluder2d/index.r3f';
import '../../../nodes/2d/navigationregion2d/index';
import '../../../nodes/2d/navigationregion2d/index.r3f';
import '../../../nodes/2d/path2d/index';
import '../../../nodes/2d/path2d/index.r3f';
import '../../../nodes/2d/ui/subviewportcontainer/index';
import '../../../nodes/2d/ui/subviewportcontainer/index.r3f';
import '../../../nodes/viewport/subviewport/index';
import '../../../nodes/viewport/subviewport/index.r3f';
import { liveTreeOfText } from '../../liveSceneTree.testkit';
import { NO_PATCHES } from '../../nodePatch';
import { staticSnapshot } from '../../../resources/reading/staticSnapshot.testkit';
import type { Rect2 } from '../../../godot/math/rect2';
import type { ViewportFrame } from '../../editRect/windowFrames';
import { canvasItemAt, type PickReads } from './canvasItemPick';

function pick(
  body: string,
  rects: Record<string, Rect2>,
  point: { x: number; y: number },
  {
    zoom = 1,
    editableOf = (path: string) => path as string | null,
    subResources = '',
    windows = {} as Record<string, ViewportFrame>,
  } = {}
) {
  const reads: PickReads = {
    editRectOf: (path) => rects[path],
    windowFrameOf: (path) => windows[path],
    editableOf,
    resources: staticSnapshot({}),
  };
  const text = `[gd_scene format=3]\n\n${subResources}\n[node name="Main" type="Node2D"]\n${body}`;
  return canvasItemAt(liveTreeOfText(text), NO_PATCHES, reads, { point, zoom });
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

  it('refuses an item scaled to zero, which no point of the canvas holds', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(500, 500)\nscale = Vector2(0, 0)\n';
    expect(pick(body, { 'Main/A': BOX }, { x: 9, y: 0 })).toBeNull();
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

  it('picks an item whose lock is set to false', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\nmetadata/_edit_lock_ = false\n';
    expect(pick(body, { 'Main/A': BOX }, { x: 100, y: 100 })).toBe('Main/A');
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

  it('skips a hit whose editable node is no canvas item for the one under it', () => {
    const body =
      '[node name="A" type="Node2D" parent="."]\nposition = Vector2(100, 100)\n\n' +
      '[node name="N" type="Node" parent="."]\n\n' +
      '[node name="B" type="Node2D" parent="N"]\nposition = Vector2(100, 100)\n';
    const editableOf = (path: string) => (path === 'Main/N/B' ? 'Main/N' : path);
    expect(pick(body, { 'Main/A': BOX, 'Main/N/B': BOX }, { x: 100, y: 100 }, { editableOf })).toBe('Main/A');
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
    [
      'CollisionShape2D circle within the tolerance',
      'CollisionShape2D',
      'shape = SubResource("r")\n[sub_resource type="CircleShape2D" id="r"]\nradius = 10.0',
      { x: 17, y: 0 },
      true,
    ],
    [
      'CollisionShape2D circle past the tolerance',
      'CollisionShape2D',
      'shape = SubResource("r")\n[sub_resource type="CircleShape2D" id="r"]\nradius = 10.0',
      { x: 18, y: 0 },
      false,
    ],
    [
      'LightOccluder2D closed polygon',
      'LightOccluder2D',
      'occluder = SubResource("r")\n[sub_resource type="OccluderPolygon2D" id="r"]\npolygon = PackedVector2Array(0, 0, 100, 0, 0, 100)',
      { x: 20, y: 20 },
      true,
    ],
    [
      'LightOccluder2D open line, no closing segment',
      'LightOccluder2D',
      'occluder = SubResource("r")\n[sub_resource type="OccluderPolygon2D" id="r"]\nclosed = false\npolygon = PackedVector2Array(0, 0, 100, 0, 0, 100)',
      { x: 20, y: 20 },
      false,
    ],
    [
      'NavigationRegion2D outline',
      'NavigationRegion2D',
      'navigation_polygon = SubResource("r")\n[sub_resource type="NavigationPolygon" id="r"]\noutlines = Array[PackedVector2Array]([PackedVector2Array(0, 0, 100, 0, 0, 100)])',
      { x: 20, y: 20 },
      true,
    ],
    [
      'NavigationRegion2D outside its outline',
      'NavigationRegion2D',
      'navigation_polygon = SubResource("r")\n[sub_resource type="NavigationPolygon" id="r"]\noutlines = Array[PackedVector2Array]([PackedVector2Array(0, 0, 100, 0, 0, 100)])',
      { x: 80, y: 80 },
      false,
    ],
    [
      'Path2D near its curve',
      'Path2D',
      'curve = SubResource("r")\n[sub_resource type="Curve2D" id="r"]\n_data = {\n"points": PackedVector2Array(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0)\n}',
      { x: 50, y: 8 },
      true,
    ],
    [
      'Path2D past the tolerance',
      'Path2D',
      'curve = SubResource("r")\n[sub_resource type="Curve2D" id="r"]\n_data = {\n"points": PackedVector2Array(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 0)\n}',
      { x: 50, y: 8.5 },
      false,
    ],
  ])('%s', (_case, type, written, point, isPicked) => {
    const [properties, subResources = ''] = written.split(/\n(?=\[sub_resource)/);
    const body = `[node name="N" type="${type}" parent="."]\n${properties}\n`;
    const everywhere = { x: -1000, y: -1000, w: 2000, h: 2000 };
    expect(pick(body, { 'Main/N': everywhere }, point, { subResources })).toBe(isPicked ? 'Main/N' : null);
  });

  describe('in a SubViewport', () => {
    const viewport = (container: string, item = 'position = Vector2(10, 10)') =>
      `[node name="C" type="SubViewportContainer" parent="."]\noffset_left = 100.0\noffset_top = 100.0\n` +
      `offset_right = 200.0\noffset_bottom = 200.0\n${container}\n\n` +
      '[node name="V" type="SubViewport" parent="C"]\nsize = Vector2i(50, 50)\n\n' +
      `[node name="A" type="Node2D" parent="C/V"]\n${item}\n`;
    const CONTAINER = { 'Main/C': { x: 0, y: 0, w: 100, h: 100 } };

    it('picks an item through the container transform', () => {
      expect(pick(viewport(''), CONTAINER, { x: 112, y: 110 })).toBe('Main/C/V/A');
    });

    it('scales the item by the shrink of a stretching container', () => {
      expect(pick(viewport('stretch = true\nstretch_shrink = 2'), CONTAINER, { x: 120, y: 120 })).toBe(
        'Main/C/V/A'
      );
    });

    it('picks nothing in a hidden container', () => {
      expect(pick(viewport('visible = false'), CONTAINER, { x: 110, y: 110 })).toBe(null);
    });

    it('picks the container, not an item past the visible rect of the viewport', () => {
      const outside = 'position = Vector2(60, 10)';
      expect(pick(viewport('', outside), CONTAINER, { x: 160, y: 110 })).toBe('Main/C');
    });
  });

  describe('in an embedded Window', () => {
    const window = (item: string) =>
      `[node name="W" type="Window" parent="."]

[node name="A" type="Node2D" parent="W"]
${item}
`;
    const FRAME: ViewportFrame = {
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 100, ty: 50 },
      visibleSize: { x: 40, y: 40 },
    };
    const RECTS = { 'Main/W/A': BOX };

    it('picks an item through the frame its embedder draws the window in', () => {
      const item = 'position = Vector2(10, 10)';
      expect(pick(window(item), RECTS, { x: 120, y: 70 }, { windows: { 'Main/W': FRAME } })).toBe('Main/W/A');
    });

    it('picks nothing in a window no embedder draws', () => {
      expect(pick(window('position = Vector2(10, 10)'), RECTS, { x: 120, y: 70 })).toBe(null);
    });

    it('picks nothing past the visible rect of the window', () => {
      const item = 'position = Vector2(45, 10)';
      expect(pick(window(item), RECTS, { x: 190, y: 70 }, { windows: { 'Main/W': FRAME } })).toBe(null);
    });
  });
});
