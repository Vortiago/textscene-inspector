import type * as THREE from 'three';
import type { Rgba } from '../../godot/math/math.js';
import { rect2SetInto, type Rect2 } from '../../godot/math/rect2.js';
import {
  type CanvasItemDraw,
  FLAGS,
  instanceBatchGeometry,
  instanceRecord,
  modulatedInto,
  zeroBatchGeometry,
  WHITE,
  modulated,
  type InstanceRecord,
} from './canvasInstance.js';
import { DEFAULT_TEXEL_SIZE, type TexelSize } from './canvasTexture.js';
import {
  CANVAS_RECT_MODULATION,
  CANVAS_RECT_NINEPATCH_MARGINS,
  CANVAS_RECT_DST_RECT,
  CANVAS_RECT_SRC_RECT,
  INSTANCE_FLAGS_CLIP_RECT_UV,
  INSTANCE_FLAGS_TRANSPOSE_RECT,
  CANVAS_QUAD_INDICES,
  CANVAS_QUAD_FLOAT_ATTRIBUTES,
  INSTANCE_FLAGS_NINEPATCH_DRAW_CENTER,
  INSTANCE_FLAGS_NINEPATCH_H_MODE_SHIFT,
  INSTANCE_FLAGS_NINEPATCH_V_MODE_SHIFT,
  CANVAS_RECT_NINEPATCH_PIXEL_SIZE,
  CANVAS_RECT,
} from '../../godot/rendering/canvasRenderer.js';

/** `Item::CommandRect`: a rect of an item, in the item's pixels, with a texture region in texels. */
export interface CanvasRectCommand {
  readonly rect: Rect2;
  readonly source: Rect2;
  readonly modulate: Rgba;
  readonly flags: number;
}

/** A region the batch owns, with separate storage for both rects. */
export type MutableCanvasRectCommand = { -readonly [K in keyof CanvasRectCommand]: CanvasRectCommand[K] };

interface RegionOptions {
  readonly transpose?: boolean;
  readonly clipUv?: boolean;
}

/** Rect storage for one command. Both rects belong to the caller even when the inputs alias. */
export function mutableCanvasRect(): MutableCanvasRectCommand {
  return { rect: { x: 0, y: 0, w: 0, h: 0 }, source: { x: 0, y: 0, w: 0, h: 0 }, modulate: WHITE, flags: 0 };
}

/**
 * `canvas_item_add_texture_rect_region` (`renderer_canvas_cull.cpp:1624`): a negative size flips.
 * @perFrame
 */
export function textureRectRegion(
  rect: Rect2,
  source: Rect2,
  modulate: Rgba,
  options?: RegionOptions
): CanvasRectCommand {
  return textureRectRegionInto(mutableCanvasRect(), rect, source, modulate, options);
}

/**
 * Writes a texture region into the batch's record, recalculating both flips and all flags on every edit.
 * @perFrame
 */
export function textureRectRegionInto(
  out: MutableCanvasRectCommand,
  rect: Rect2,
  source: Rect2,
  modulate: Rgba,
  options?: RegionOptions
): MutableCanvasRectCommand {
  let flags: number = CANVAS_RECT.REGION;
  let { w, h } = rect;
  let sourceW = source.w;
  let sourceH = source.h;
  if (w < 0) {
    flags |= CANVAS_RECT.FLIP_H;
    w = -w;
  }
  if (sourceW < 0) {
    flags ^= CANVAS_RECT.FLIP_H;
    sourceW = -sourceW;
  }
  if (h < 0) {
    flags |= CANVAS_RECT.FLIP_V;
    h = -h;
  }
  if (sourceH < 0) {
    flags ^= CANVAS_RECT.FLIP_V;
    sourceH = -sourceH;
  }
  if (options?.transpose) {
    flags |= CANVAS_RECT.TRANSPOSE;
    const width = w;
    w = h;
    h = width;
  }
  if (options?.clipUv) flags |= CANVAS_RECT.CLIP_UV;
  rect2SetInto(out.rect, rect.x, rect.y, w, h);
  rect2SetInto(out.source, source.x, source.y, sourceW, sourceH);
  out.modulate = modulate;
  out.flags = flags;
  return out;
}

/** `InstanceData` of `command` with no light (`renderer_canvas_render_rd.cpp:2406-2531`). */
export function rectInstanceData(
  command: CanvasRectCommand,
  item: CanvasItemDraw,
  /** The texture's `texpixel_size`, or nothing for a rect with no texture. */
  texelSize: TexelSize | undefined
): ArrayBuffer {
  const record = instanceRecord(item);
  writeRectInstance(record, command, item, texelSize);
  return record.bytes;
}

/**
 * Writes the rect members of `record`: the caller owns its world and instance uniforms, and reuses it.
 * @perFrame
 */
export function writeRectInstance(
  { floats, words }: InstanceRecord,
  command: CanvasRectCommand,
  item: CanvasItemDraw,
  texelSize: TexelSize | undefined,
  modulation: Rgba = { r: 0, g: 0, b: 0, a: 0 }
): void {
  const { r, g, b, a } = modulatedInto(modulation, command.modulate, item);
  writeLanes(floats, CANVAS_RECT_MODULATION, r, g, b, a);
  writeDestRect(floats, command.rect);
  writeSourceRect(floats, command, texelSize);
  words[FLAGS] = texelSize ? instanceFlags(command.flags) : 0;
}

/** Lane by lane, not through an array: a batch writes this for each rect. */
function writeLanes(floats: Float32Array, offset: number, x: number, y: number, z: number, w: number): void {
  floats[offset] = x;
  floats[offset + 1] = y;
  floats[offset + 2] = z;
  floats[offset + 3] = w;
}

/** The rect with a negative size turned positive from its far edge. */
function writeDestRect(floats: Float32Array, { x, y, w, h }: Rect2): void {
  writeLanes(floats, CANVAS_RECT_DST_RECT, w < 0 ? x + w : x, h < 0 ? y + h : y, Math.abs(w), Math.abs(h));
}

/** The texture's region in 0 to 1, its size negated by a flip. */
function writeSourceRect(
  floats: Float32Array,
  { flags, source }: CanvasRectCommand,
  texelSize: TexelSize | undefined
): void {
  if (!texelSize) return writeLanes(floats, CANVAS_RECT_SRC_RECT, 0, 0, 1, 1);
  const isRegion = flags & CANVAS_RECT.REGION;
  const w = isRegion ? source.w * texelSize.x : 1;
  const h = isRegion ? source.h * texelSize.y : 1;
  writeLanes(
    floats,
    CANVAS_RECT_SRC_RECT,
    isRegion ? source.x * texelSize.x : 0,
    isRegion ? source.y * texelSize.y : 0,
    flags & CANVAS_RECT.FLIP_H ? -w : w,
    flags & CANVAS_RECT.FLIP_V ? -h : h
  );
}

function instanceFlags(flags: number): number {
  return (
    (flags & CANVAS_RECT.TRANSPOSE ? INSTANCE_FLAGS_TRANSPOSE_RECT : 0) |
    (flags & CANVAS_RECT.CLIP_UV ? INSTANCE_FLAGS_CLIP_RECT_UV : 0)
  );
}

/**
 * The geometry of a batch of rects or nine-patches: one instance for each record.
 * @canonical The instanced geometry of a canvas quad batch
 * @perFrame
 */
export function quadBatchGeometry(records: readonly ArrayBuffer[]): THREE.InstancedBufferGeometry {
  return instanceBatchGeometry(records, CANVAS_QUAD_FLOAT_ATTRIBUTES, CANVAS_QUAD_INDICES);
}

/** The same quad layout when all the records start empty. */
export function emptyQuadBatchGeometry(count: number): THREE.InstancedBufferGeometry {
  return zeroBatchGeometry(count, CANVAS_QUAD_FLOAT_ATTRIBUTES, CANVAS_QUAD_INDICES);
}

/** The nine-patch of `CanvasItem.draw_style_box` and `NinePatchRect`: `Item::CommandNinePatch`. */
export interface CanvasNinePatchCommand {
  /** The patch in the item's pixels. */
  readonly rect: Rect2;
  /** The texture's region in texels: the whole texture when its size is zero. */
  readonly source: Rect2;
  readonly modulate: Rgba;
  /** In the source's texels: left, top, right, bottom (`renderer_canvas_cull.cpp:1677-1680`). */
  readonly margins: readonly [number, number, number, number];
  readonly axisX: NinePatchAxisMode;
  readonly axisY: NinePatchAxisMode;
  readonly drawsCenter: boolean;
}

/** `RS::NinePatchAxisMode`, in its order. */
export const NINE_PATCH_AXIS_MODES = ['stretch', 'tile', 'tile_fit'] as const;
export type NinePatchAxisMode = (typeof NINE_PATCH_AXIS_MODES)[number];

/** `InstanceData` of a nine-patch with no light (`renderer_canvas_render_rd.cpp:2560-2608`). */
export function ninePatchInstanceData(
  command: CanvasNinePatchCommand,
  item: CanvasItemDraw,
  /** The texture's `texpixel_size`, or nothing for a nine-patch with no texture. */
  texelSize: TexelSize | undefined
): ArrayBuffer {
  const record = instanceRecord(item);
  const { floats, words } = record;
  const { source } = command;
  const hasSource = source.x !== 0 || source.y !== 0 || source.w !== 0 || source.h !== 0;
  if (texelSize && hasSource) {
    floats.set(
      [source.x * texelSize.x, source.y * texelSize.y, source.w * texelSize.x, source.h * texelSize.y],
      CANVAS_RECT_SRC_RECT
    );
    floats.set([1 / source.w, 1 / source.h], CANVAS_RECT_NINEPATCH_PIXEL_SIZE);
  } else {
    const { x, y } = texelSize ?? DEFAULT_TEXEL_SIZE;
    floats.set([0, 0, 1, 1], CANVAS_RECT_SRC_RECT);
    floats.set([x, y], CANVAS_RECT_NINEPATCH_PIXEL_SIZE);
  }
  const { r, g, b, a } = modulated(command.modulate, item);
  floats.set([r, g, b, a], CANVAS_RECT_MODULATION);
  floats.set(command.margins, CANVAS_RECT_NINEPATCH_MARGINS);
  floats.set(rectValuesAsGiven(command.rect), CANVAS_RECT_DST_RECT);
  words[FLAGS] =
    (axisModeIndex(command.axisX) << INSTANCE_FLAGS_NINEPATCH_H_MODE_SHIFT) |
    (axisModeIndex(command.axisY) << INSTANCE_FLAGS_NINEPATCH_V_MODE_SHIFT) |
    (command.drawsCenter ? INSTANCE_FLAGS_NINEPATCH_DRAW_CENTER : 0);
  return record.bytes;
}

function axisModeIndex(mode: NinePatchAxisMode): number {
  const index = NINE_PATCH_AXIS_MODES.indexOf(mode);
  if (index < 0) throw new Error(`expected an axis mode of ${NINE_PATCH_AXIS_MODES.join(', ')}, got ${mode}`);
  return index;
}

/** Godot turns no negative size of a nine-patch (`renderer_canvas_render_rd.cpp:2564`). */
const rectValuesAsGiven = ({ x, y, w, h }: Rect2) => [x, y, w, h];
