import { describe, expect, it } from 'vitest';
import '../../nodes/base/node2d/index';
import '../../nodes/base/node2d/index.r3f';
import { CanvasItemTextureRepeat } from '../../godot/scene/canvasItem';
import { liveTreeOfText } from '../liveSceneTree.testkit';
import type { PatchLookup } from '../nodePatch';
import { staticSnapshot } from '../../resources/reading/staticSnapshot.testkit';
import { clickedItemOf } from './clickedItem';
import { clickedItemOfText } from './selectsOnClick.testkit';

describe('clickedItemOf', () => {
  it.each([
    ['its own repeat', 'texture_repeat = 3', undefined, CanvasItemTextureRepeat.MIRROR],
    ['the repeat its parent names', '', 'texture_repeat = 2', CanvasItemTextureRepeat.ENABLED],
    [
      'no parent repeat above a top-level item',
      'top_level = true',
      'texture_repeat = 2',
      CanvasItemTextureRepeat.DISABLED,
    ],
    ['the default where no item names one', '', '', CanvasItemTextureRepeat.DISABLED],
  ])('resolves %s', (_case, own, parent, repeat) => {
    expect(clickedItemOfText('Node2D', own, { parent }).textureRepeatInTree()).toBe(repeat);
  });

  it('reads what the loader built for a file', () => {
    const image = { width: 1 };
    const item = clickedItemOfText('Node2D', '', { loaded: { 'res://a.png': image } });
    expect(item.loadedFile({ busTypes: ['texture'], cacheOf: () => null as never }, 'res://a.png')).toBe(
      image
    );
  });

  it('reads the repeat a placement patched over the parent', () => {
    const tree = liveTreeOfText(
      '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="Node2D" parent="."]\n'
    );
    const placed: PatchLookup = { get: (path) => (path === 'Main' ? { texture_repeat: 3 } : undefined) };
    const { step } = tree.at('Main/X')!;
    const context = { tree, placed, resources: staticSnapshot({}) };
    expect(clickedItemOf(context, 'Main/X', step.node, step.scope, undefined).textureRepeatInTree()).toBe(
      CanvasItemTextureRepeat.MIRROR
    );
  });

  it('answers a missing edit rect as null', () => {
    expect(clickedItemOfText('Node2D', '').editRect).toBeNull();
  });
});
