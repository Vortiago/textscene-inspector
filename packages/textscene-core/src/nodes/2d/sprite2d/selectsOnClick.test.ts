import { describe, expect, it } from 'vitest';
import './index';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { sprite2DSelectsOnClick } from './selectsOnClick';

/** An RGBA8 Image whose texels are opaque where `rows` hold `#`, one string a row. */
function imageSection(id: string, rows: readonly string[]): string {
  const bytes = rows.flatMap((row) => [...row].flatMap((c) => [255, 255, 255, c === '#' ? 255 : 0]));
  const data = btoa(String.fromCharCode(...bytes));
  return `[sub_resource type="Image" id="${id}"]
data = {"data": PackedByteArray("${data}"), "format": "RGBA8", "width": ${rows[0]!.length}, "height": ${rows.length}, "mipmaps": false}
[sub_resource type="ImageTexture" id="tex_${id}"]
image = SubResource("${id}")
`;
}

/** 4 x 2 texels: opaque at (0, 0) and (2, 1). */
const SHEET = imageSection('sheet', ['#...', '..#.']);
const SHEET_TEXTURE = 'texture = SubResource("tex_sheet")\ncentered = false';

const clickAt = (properties: string, x: number, y: number, subResources = SHEET) =>
  sprite2DSelectsOnClick(clickedItemOfText('Sprite2D', properties, { subResources }), { x, y }, 0);

describe('sprite2DSelectsOnClick', () => {
  it.each([
    ['an opaque texel', SHEET_TEXTURE, 0.5, 0.5, true],
    ['a transparent texel', SHEET_TEXTURE, 1.5, 0.5, false],
    ['an opaque texel on the second row', SHEET_TEXTURE, 2.5, 1.5, true],
    ['right of the rect', SHEET_TEXTURE, 4.5, 0.5, false],
    ['left of the rect', SHEET_TEXTURE, -0.5, 0.5, false],
    ['the opaque texel flipped by flip_h', `${SHEET_TEXTURE}\nflip_h = true`, 3.5, 0.5, true],
    ['the opaque texel flipped away by flip_h', `${SHEET_TEXTURE}\nflip_h = true`, 0.5, 0.5, false],
    ['the opaque texel flipped by flip_v', `${SHEET_TEXTURE}\nflip_v = true`, 0.5, 1.5, true],
    ['the opaque texel flipped away by flip_v', `${SHEET_TEXTURE}\nflip_v = true`, 0.5, 0.5, false],
    [
      'a texel of the region',
      `${SHEET_TEXTURE}\nregion_enabled = true\nregion_rect = Rect2(2, 0, 2, 2)`,
      0.5,
      1.5,
      true,
    ],
    [
      'a transparent texel of the region',
      `${SHEET_TEXTURE}\nregion_enabled = true\nregion_rect = Rect2(2, 0, 2, 2)`,
      0.5,
      0.5,
      false,
    ],
    ['the opaque texel of frame 1', `${SHEET_TEXTURE}\nhframes = 2\nframe = 1`, 0.5, 1.5, true],
    ['the same point of frame 0', `${SHEET_TEXTURE}\nhframes = 2`, 0.5, 1.5, false],
    ['the opaque texel of a centred sprite', 'texture = SubResource("tex_sheet")', -1.5, -0.5, true],
    ['the old origin of an offset sprite', `${SHEET_TEXTURE}\noffset = Vector2(10, 20)`, 0.5, 0.5, false],
    ['the opaque texel of an offset sprite', `${SHEET_TEXTURE}\noffset = Vector2(10, 20)`, 10.5, 20.5, true],
  ])('%s', (_case, properties, x, y, selects) => {
    expect(clickAt(properties, x, y)).toBe(selects);
  });

  it.each([
    ['clamps past the texture by default', 0, 4.5, false],
    ['wraps with texture_repeat enabled', 2, 4.5, true],
    ['mirrors with texture_repeat mirror', 3, 7.5, true],
    ['mirrors an even span without a flip', 3, 8.5, true],
  ])('a region wider than the texture %s', (_case, repeat, x, selects) => {
    const properties = `${SHEET_TEXTURE}\nregion_enabled = true\nregion_rect = Rect2(0, 0, 12, 2)\ntexture_repeat = ${repeat}`;
    expect(clickAt(properties, x, 0.5)).toBe(selects);
  });

  it('selects nothing without a texture', () => {
    expect(clickAt('centered = false', 0.5, 0.5)).toBe(false);
  });

  it('cuts an AtlasTexture of the sheet by its region', () => {
    const subResources = `${SHEET}[sub_resource type="AtlasTexture" id="cell"]
atlas = SubResource("tex_sheet")
region = Rect2(2, 0, 2, 2)
`;
    const properties = 'texture = SubResource("cell")\ncentered = false';
    expect([
      clickAt(properties, 0.5, 1.5, subResources),
      clickAt(properties, 0.5, 0.5, subResources),
    ]).toEqual([true, false]);
  });

  it.each([
    ['inside the edit rect', { x: 1, y: 1 }, true],
    ['outside the edit rect', { x: 9, y: 1 }, false],
  ])('keeps the edit rect for a texture with no CPU size, %s', (_case, point, selects) => {
    const item = clickedItemOfText('Sprite2D', 'texture = SubResource("gradient")', {
      subResources: '[sub_resource type="GradientTexture2D" id="gradient"]\nwidth = 4\nheight = 4\n',
      editRect: { x: 0, y: 0, w: 4, h: 4 },
    });
    expect(sprite2DSelectsOnClick(item, point, 0)).toBe(selects);
  });

  it('takes the repeat a parent names', () => {
    const properties = `${SHEET_TEXTURE}\nregion_enabled = true\nregion_rect = Rect2(0, 0, 12, 2)`;
    const item = clickedItemOfText('Sprite2D', properties, {
      subResources: SHEET,
      parent: 'texture_repeat = 2',
    });
    expect(sprite2DSelectsOnClick(item, { x: 4.5, y: 0.5 }, 0)).toBe(true);
  });

  it.each([
    ['an opaque texel', { x: 2.5, y: 1.5 }, true],
    ['a clear texel', { x: 1.5, y: 1.5 }, false],
  ])('reads %s of a texture file from the pixels the loader decoded', (_case, point, selects) => {
    // 4 x 2 texels, top row first: opaque at (0, 0) and (2, 1).
    const alpha = [255, 0, 0, 0, 0, 0, 255, 0];
    const data = new Uint8Array(alpha.flatMap((a) => [255, 255, 255, a]));
    const item = clickedItemOfText('Sprite2D', 'texture = ExtResource("png")\ncentered = false', {
      subResources: '[ext_resource type="Texture2D" path="res://sheet.png" id="png"]',
      loaded: { 'res://sheet.png': { image: { data, width: 4, height: 2 } } },
    });
    expect(sprite2DSelectsOnClick(item, point, 0)).toBe(selects);
  });
});
