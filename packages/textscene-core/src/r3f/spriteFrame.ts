/**
 * Sprite-frame composition: the region_rect and hframes/vframes UV math for
 * Sprite2D and Sprite3D. Godot's SpriteBase takes a base rect (the region when
 * `region_enabled`, else the full texture) and then subdivides it by the frame
 * grid, so region and frames compose.
 *
 * The frame's UV window is set apart from the sampler clone on purpose. three keys a
 * GPU texture by source and sampler state, never by offset or repeat, so a frame
 * change moves the window on the clone already drawn and uploads nothing.
 */

import type * as THREE from 'three';
import { imageSize, type ImageSize } from '../resources/formats/image/imagePixels';
import type { Rect2 } from '../godot/math/rect2';
import type { Vector2 } from '../godot/math/vector';
import { FULL_UV_WINDOW, regionUvWindow, type UvWindow } from './uvWindow';
import { frameCoords } from '../godot/scene/spriteFrames';
import { snappedItemOrigin } from '../godot/rendering/pixelSnap';

/**
 * What shows where a frame's UVs fall outside the texture, which only a
 * `region_rect` bigger than its texture reaches: Godot does not clip it
 * (`Sprite2D::_get_rects`, and `Texture2D::get_rect_region` passes it through).
 * `SpriteBase3D` derives
 * `texture_repeat` from the frame's UV corners (`sprite_3d.cpp:163`), as `spriteWrapMode()` does: a
 * frame inside the texture clamps, so its edge texels stretch past it, and only an overrun tiles.
 */
type SpriteWrapMode = 'clamp' | 'repeat';

/**
 * Flip and world size stay per slice: Sprite2D mirrors by mesh scale at 1 px per
 * unit, and Sprite3D negates UVs and multiplies by `pixel_size`.
 */
export interface SpriteFrameProps {
  region_enabled: boolean;
  region_rect?: { x: number; y: number; width: number; height: number };
  hframes: number;
  vframes: number;
  frame: number;
  /** Explicit (col, row) frame coordinates; overrides the linear `frame` index. */
  frame_coords?: { x: number; y: number };
}

/**
 * A frame that is the whole of the texture it names, as an AnimatedSprite's frame is:
 * `useTexture2D` crops a sheet cell (AtlasTexture) to its own texture, so nothing is windowed.
 */
export const WHOLE_FRAME: SpriteFrameProps = Object.freeze({
  region_enabled: false,
  hframes: 1,
  vframes: 1,
  frame: 0,
});

/**
 * The current frame's UV window over `texture`: the region-then-frame-grid composition, over the
 * full-image window. `wholeSize` is the size Godot reports for a texture whose image is not that
 * size (the placeholder), which Sprite2D takes as the base rect and divides by the image's size
 * (`sprite_2d.cpp` `_get_rects`), so the window runs past the image and its edge texel stretches.
 */
export function frameUvWindow(
  texture: THREE.Texture | undefined,
  props: SpriteFrameProps,
  wholeSize?: ImageSize
): UvWindow {
  const base = regionWindow(texture, props) ?? wholeWindow(texture, wholeSize) ?? FULL_UV_WINDOW;
  return props.hframes > 1 || props.vframes > 1 ? cellWindow(base, props) : base;
}

/**
 * Frame size in texture pixels: the base rect (region when enabled, else `reportedSize`, the size
 * Godot reports for the texture), subdivided by the frame grid. Falls back to 1×1 without a
 * texture so placeholders keep a sensible scale.
 */
export function frameSizePx(
  reportedSize: ImageSize | undefined,
  props: SpriteFrameProps
): { width: number; height: number } {
  const H = Math.max(1, props.hframes);
  const V = Math.max(1, props.vframes);

  let pxW = reportedSize?.width ?? 1;
  let pxH = reportedSize?.height ?? 1;
  if (props.region_enabled && props.region_rect && reportedSize) {
    pxW = props.region_rect.width;
    pxH = props.region_rect.height;
  }
  return { width: pxW / H, height: pxH / V };
}

/**
 * The frame's rectangle in texture pixels, top row first: the source rect Godot draws
 * (`sprite_3d.cpp:812-823`).
 */
export function frameRectPx(reportedSize: ImageSize | undefined, props: SpriteFrameProps): Rect2 {
  const { width, height } = frameSizePx(reportedSize, props);
  const base = props.region_enabled && props.region_rect && reportedSize ? props.region_rect : { x: 0, y: 0 };
  const { x: col, y: row } =
    props.frame_coords ?? frameCoords({ frame: props.frame, hframes: Math.max(1, props.hframes) });
  return { x: base.x + col * width, y: base.y + row * height, w: width, h: height };
}

/**
 * Godot's `texture_repeat` (`sprite_3d.cpp:163`): repeat only where `uv`, the unflipped window the
 * quad draws, leaves `[0, 1]`, on strict tests. Flips only swap the box's diagonal,
 * and our v-window is Godot's mirrored about 0.5, which the test is symmetric under.
 */
export function spriteWrapMode(uv: UvWindow): SpriteWrapMode {
  const outside = (min: number, size: number): boolean => min < 0 || min + size > 1;
  return outside(uv.offset.x, uv.repeat.x) || outside(uv.offset.y, uv.repeat.y) ? 'repeat' : 'clamp';
}

/**
 * The region's window, or null for no region. Without the image's dimensions there is no
 * sub-rectangle, so the sprite renders the full texture (the linter warns on region misuse).
 */
function regionWindow(texture: THREE.Texture | undefined, props: SpriteFrameProps): UvWindow | null {
  const rect = props.region_enabled ? props.region_rect : undefined;
  return rect ? windowOver(texture, { x: rect.x, y: rect.y, w: rect.width, h: rect.height }) : null;
}

function wholeWindow(texture: THREE.Texture | undefined, wholeSize: ImageSize | undefined): UvWindow | null {
  return wholeSize?.width && wholeSize.height
    ? windowOver(texture, { x: 0, y: 0, w: wholeSize.width, h: wholeSize.height })
    : null;
}

/** `rect`, in the texture's own pixels, as a window. Null without the image's dimensions. */
function windowOver(texture: THREE.Texture | undefined, rect: Rect2): UvWindow | null {
  const size = imageSize(texture?.image);
  return size && size.width && size.height ? regionUvWindow(rect, { x: size.width, y: size.height }) : null;
}

/**
 * The frame's cell of the grid over `base`, the full image or the region's window. three's `v` runs
 * bottom-up and Godot's image `y` top-down, so row 0 sits at the top of `base`.
 */
function cellWindow({ repeat, offset }: UvWindow, props: SpriteFrameProps): UvWindow {
  const H = Math.max(1, props.hframes);
  const V = Math.max(1, props.vframes);
  const { x: col, y: row } = props.frame_coords ?? frameCoords({ frame: props.frame, hframes: H });
  return {
    repeat: { x: repeat.x / H, y: repeat.y / V },
    offset: { x: offset.x + col * (repeat.x / H), y: offset.y + repeat.y - (row + 1) * (repeat.y / V) },
  };
}

/** How a sprite places its frame: Sprite2D's and AnimatedSprite2D's shared properties. */
export interface SpritePlacement {
  readonly offset: Vector2;
  readonly centered: boolean;
  readonly flip_h: boolean;
  readonly flip_v: boolean;
}

/** The rect a sprite draws a frame of `w` by `h` with, a flip as a negative size (`sprite_2d.cpp:95-130`). */
export function spriteDestRect(
  w: number,
  h: number,
  { offset, centered, flip_h, flip_v }: SpritePlacement
): Rect2 {
  return {
    x: offset.x - (centered ? w / 2 : 0),
    y: offset.y - (centered ? h / 2 : 0),
    w: flip_h ? -w : w,
    h: flip_v ? -h : h,
  };
}

// sprite_2d.cpp:113-120
export function pixelSnappedPlacement<P extends SpritePlacement>(placement: P, w: number, h: number): P {
  const { x, y } = spriteDestRect(w, h, placement);
  return { ...placement, centered: false, offset: { x: snappedItemOrigin(x), y: snappedItemOrigin(y) } };
}
