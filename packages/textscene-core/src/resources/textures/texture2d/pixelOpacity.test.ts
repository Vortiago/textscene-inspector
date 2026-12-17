import { describe, expect, it } from 'vitest';
import { clickedItemOfText } from '../../../r3f/editRect/selectsOnClick.testkit';
import { TEXTURE_2D } from './kind';
import { pixelOpacityOf } from './pixelOpacity';

/** A 2 x 1 RGBA8 ImageTexture, opaque on the left, under `extra` sub-resources. */
const PAIR = `[sub_resource type="Image" id="pair"]
data = {"data": PackedByteArray("${btoa(String.fromCharCode(1, 2, 3, 255, 1, 2, 3, 0))}"), "format": "RGBA8", "width": 2, "height": 1, "mipmaps": false}
[sub_resource type="ImageTexture" id="image"]
image = SubResource("pair")
`;

function opacityOf(texture: string, extra = '') {
  const item = clickedItemOfText('Sprite2D', `texture = SubResource("${texture}")`, {
    subResources: PAIR + extra,
  });
  return pixelOpacityOf(item.resourceOf('SubResource("' + texture + '")', TEXTURE_2D)!, () => undefined);
}

describe('pixelOpacityOf', () => {
  it.each([
    ['an opaque texel', 0, true],
    ['a transparent texel', 1, false],
    ['a texel past the right edge, clamped to the last', 5, false],
    ['a texel before the left edge, clamped to the first', -3, true],
  ])('an ImageTexture answers %s', (_case, x, isOpaque) => {
    expect(opacityOf('image').isOpaque(x, 0)).toBe(isOpaque);
  });

  it('an AtlasTexture reports its region and margin as its size', () => {
    const atlas = `[sub_resource type="AtlasTexture" id="cell"]
atlas = SubResource("image")
region = Rect2(1, 0, 1, 1)
margin = Rect2(0, 0, 1, 0)
`;
    expect(opacityOf('cell', atlas).size).toEqual({ width: 2, height: 1 });
  });

  it('a CanvasTexture follows its diffuse texture', () => {
    const canvas = `[sub_resource type="CanvasTexture" id="canvas"]
diffuse_texture = SubResource("image")
`;
    const { size, isOpaque } = opacityOf('canvas', canvas);
    expect([size, isOpaque(0, 0), isOpaque(1, 0)]).toEqual([{ width: 2, height: 1 }, true, false]);
  });

  it('a CanvasTexture with no diffuse texture is one texel and never opaque', () => {
    const canvas = '[sub_resource type="CanvasTexture" id="canvas"]\n';
    const { size, isOpaque } = opacityOf('canvas', canvas);
    expect([size, isOpaque(0, 0)]).toEqual([{ width: 1, height: 1 }, false]);
  });

  it('a procedural texture has no CPU size and answers opaque', () => {
    const gradient = '[sub_resource type="GradientTexture2D" id="gradient"]\n';
    const { size, isOpaque } = opacityOf('gradient', gradient);
    expect([size, isOpaque(0, 0)]).toEqual([null, true]);
  });
});
