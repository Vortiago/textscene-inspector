import { describe, expect, it } from 'vitest';
import '../../../nodes/base/node2d/index';
import '../../../nodes/base/node2d/index.r3f';
import '../../../nodes/2d/ui/subviewportcontainer/index';
import '../../../nodes/2d/ui/subviewportcontainer/index.r3f';
import '../../../nodes/viewport/subviewport/index';
import '../../../nodes/viewport/subviewport/index.r3f';
import '../../../nodes/windows/window/index';
import '../../../nodes/windows/window/index.r3f';
import { liveTreeOfText } from '../../liveSceneTree.testkit';
import { NO_PATCHES } from '../../nodePatch';
import { transform2DOrigin } from '../../../godot/math/transform2d';
import type { Rect2 } from '../../../godot/math/rect2';
import type { ViewportFrame } from '../../editRect/windowFrames';
import { isVisibleInTree, stageTransformOf, viewportFrameOf, type StageReads } from './stageTransform';

const CONTAINER_RECT: Rect2 = { x: 0, y: 0, w: 100, h: 60 };

function treeOf(container: string, viewport = 'size = Vector2i(50, 30)') {
  return liveTreeOfText(
    '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n' +
      `[node name="C" type="SubViewportContainer" parent="."]\noffset_left = 10.0\noffset_top = 20.0\n${container}\n\n` +
      `[node name="V" type="SubViewport" parent="C"]\n${viewport}\n\n` +
      '[node name="A" type="Node2D" parent="C/V"]\nposition = Vector2(5, 5)\n'
  );
}

function readsOf(windows: Record<string, ViewportFrame> = {}): StageReads {
  return {
    editRectOf: (path) => (path === 'Main/C' ? CONTAINER_RECT : undefined),
    windowFrameOf: (path) => windows[path],
  };
}

const reads = readsOf();

describe('viewportFrameOf', () => {
  it('places a viewport at its container, at its own size', () => {
    const frame = viewportFrameOf(treeOf(''), NO_PATCHES, reads, 'Main/C/V');
    expect(frame).toEqual({
      transform: { a: 1, b: 0, c: 0, d: 1, tx: 10, ty: 20 },
      visibleSize: { x: 50, y: 30 },
    });
  });

  it('scales a stretching container’s viewport by its shrink, sized to the container over it', () => {
    const frame = viewportFrameOf(
      treeOf('stretch = true\nstretch_shrink = 2'),
      NO_PATCHES,
      reads,
      'Main/C/V'
    );
    expect(frame).toEqual({
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 10, ty: 20 },
      visibleSize: { x: 50, y: 30 },
    });
  });

  it('scales by the stretch of a 2D size override', () => {
    const viewport =
      'size = Vector2i(50, 30)\nsize_2d_override = Vector2i(25, 10)\nsize_2d_override_stretch = true';
    const frame = viewportFrameOf(treeOf('', viewport), NO_PATCHES, reads, 'Main/C/V');
    expect(frame).toEqual({
      transform: { a: 2, b: 0, c: 0, d: 3, tx: 10, ty: 20 },
      visibleSize: { x: 25, y: 10 },
    });
  });

  it('answers null under a hidden container', () => {
    expect(viewportFrameOf(treeOf('visible = false'), NO_PATCHES, reads, 'Main/C/V')).toBeNull();
  });
});

describe('viewportFrameOf an embedded window', () => {
  const FRAME: ViewportFrame = {
    transform: { a: 2, b: 0, c: 0, d: 2, tx: 4, ty: 6 },
    visibleSize: { x: 40, y: 20 },
  };
  const windowIn = (viewport: string) =>
    liveTreeOfText(
      '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n' +
        '[node name="C" type="SubViewportContainer" parent="."]\noffset_left = 10.0\noffset_top = 20.0\n\n' +
        `[node name="V" type="SubViewport" parent="C"]\nsize = Vector2i(50, 30)\n${viewport}\n\n` +
        '[node name="W" type="Window" parent="C/V"]\n'
    );

  it('places a window its embedder draws at the frame of the embedder', () => {
    const tree = windowIn('gui_embed_subwindows = true');
    expect(viewportFrameOf(tree, NO_PATCHES, readsOf({ 'Main/C/V/W': FRAME }), 'Main/C/V/W')).toEqual({
      transform: { a: 2, b: 0, c: 0, d: 2, tx: 14, ty: 26 },
      visibleSize: { x: 40, y: 20 },
    });
  });

  it('places a window the root embeds at its own frame', () => {
    const tree = windowIn('');
    expect(viewportFrameOf(tree, NO_PATCHES, readsOf({ 'Main/C/V/W': FRAME }), 'Main/C/V/W')).toEqual(FRAME);
  });

  it('answers null for a window no embedder draws', () => {
    expect(
      viewportFrameOf(windowIn('gui_embed_subwindows = true'), NO_PATCHES, reads, 'Main/C/V/W')
    ).toBeNull();
  });
});

describe('stageTransformOf', () => {
  it('composes an item in a SubViewport with the frame of its viewport', () => {
    const transform = stageTransformOf(treeOf(''), NO_PATCHES, reads, 'Main/C/V/A');
    expect(transform && transform2DOrigin(transform)).toEqual({ x: 15, y: 25 });
  });

  it('answers null for an item in a viewport the stage does not show', () => {
    expect(stageTransformOf(treeOf('visible = false'), NO_PATCHES, reads, 'Main/C/V/A')).toBeNull();
  });
});

describe('isVisibleInTree', () => {
  it('hides an item under a hidden ancestor', () => {
    expect(isVisibleInTree(treeOf('visible = false'), NO_PATCHES, 'Main/C/V/A')).toBe(false);
  });

  it('shows an item whose ancestors are all visible', () => {
    expect(isVisibleInTree(treeOf(''), NO_PATCHES, 'Main/C/V/A')).toBe(true);
  });
});
