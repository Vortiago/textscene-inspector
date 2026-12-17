import { canvasItemSamplerRepeat } from '../../../godot/scene/canvasItem';
import { rect2HasPoint } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import type { ClickedItem, SelectsOnClick } from '../../../r3f/editRect/selectsOnClick';
import { pixelOpacityOf } from '../../../resources/textures/texture2d/pixelOpacity';
import { TEXTURE_2D } from '../../../resources/textures/texture2d/kind';
import { TEXTURE_FILES } from '../../../resources/fileKinds';
import type { ImageSize } from '../../../resources/formats/image/imageSize';
import { sprite2DRectRegion } from './rectRegion';
import type { Sprite2DProperties } from './types';

// sprite_2d.cpp:375-428. A texture with no CPU size yet keeps the edit rect.
export const sprite2DSelectsOnClick: SelectsOnClick = (item, local) => {
  const props = item.node.properties as Sprite2DProperties;
  const texture = item.resourceOf(props.texture, TEXTURE_2D);
  if (!texture) return false;
  const { size, isOpaque } = pixelOpacityOf(texture, (path) => item.loadedFile(TEXTURE_FILES, path)?.image);
  if (!size) return isInEditRect(item, local);
  if (size.width === 0 || size.height === 0) return false;

  const { source, rect } = sprite2DRectRegion(props, size);
  const dst = { x: rect.x, y: rect.y, w: Math.abs(rect.w), h: Math.abs(rect.h) };
  if (!rect2HasPoint(dst, local.x, local.y)) return false;

  let qx = (local.x - dst.x) / dst.w;
  let qy = (local.y - dst.y) / dst.h;
  if (props.flip_h) qx = 1 - qx;
  if (props.flip_v) qy = 1 - qy;
  const q = repeated(
    { x: qx * source.w + source.x, y: qy * source.h + source.y },
    size,
    item.textureRepeatInTree()
  );
  return isOpaque(q.x | 0, q.y | 0);
};

function isInEditRect({ editRect }: ClickedItem, local: Vector2): boolean {
  return !!editRect && rect2HasPoint(editRect, local.x, local.y);
}

/** The texel `q` names under the repeat mode (sprite_2d.cpp:396-424). */
function repeated(q: Vector2, size: ImageSize, textureRepeat: number): Vector2 {
  const repeat = canvasItemSamplerRepeat(textureRepeat);
  if (repeat === 'clamp') {
    return { x: Math.min(q.x, size.width - 1), y: Math.min(q.y, size.height - 1) };
  }
  const isMirrored = repeat === 'mirror';
  const mirrorX = isMirrored ? (q.x / size.width) | 0 : 0;
  const mirrorY = isMirrored ? (q.y / size.height) | 0 : 0;
  const x = q.x % size.width;
  const y = q.y % size.height;
  return {
    x: mirrorX % 2 === 1 ? size.width - x - 1 : x,
    y: mirrorY % 2 === 1 ? size.height - y - 1 : y,
  };
}
