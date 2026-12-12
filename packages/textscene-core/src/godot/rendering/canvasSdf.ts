import type { Rect2 } from '../math/rect2';
import { nextPowerOfTwo } from '../math/powerOfTwo';

/** A render target's size in whole pixels. */
export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

/** `Viewport::SDFOversize` by value, as a percent of the viewport (`texture_storage.cpp:4075-4092`). */
const OVERSIZE_PERCENTS = [100, 120, 150, 200] as const;

/** `Viewport.sdf_oversize` and `sdf_scale`'s default, 120% and 50% (`viewport.h:331-332`). */
export const DEFAULT_SDF_OVERSIZE = 1;
export const DEFAULT_SDF_SCALE = 1;

/** `Viewport::SDFOversize` and `Viewport::SDFScale` values. */
export const SDF_OVERSIZES: readonly number[] = [...OVERSIZE_PERCENTS.keys()];
export const SDF_SCALES: readonly number[] = [0, 1, 2];

/** `Viewport.sdf_oversize` and `sdf_scale`, by value. */
export interface SdfSettings {
  readonly oversize: number;
  readonly scale: number;
}

/**
 * The margin `sdf_oversize` adds each side of a `length` pixel viewport (`texture_storage.cpp:4094`).
 * @perFrame
 */
export function canvasSdfMargin(length: number, oversize: number): number {
  const percent = OVERSIZE_PERCENTS[oversize]!;
  return Math.trunc((length * percent) / 100) - length;
}

/** `_render_target_get_sdf_rect` (`texture_storage.cpp:4072-4101`): the viewport grown by its margins. */
export function canvasSdfRect({ width, height }: PixelSize, oversize: number): Rect2 {
  const marginX = canvasSdfMargin(width, oversize);
  const marginY = canvasSdfMargin(height, oversize);
  // `0 - margin`: a zero margin gives 0, not -0.
  return { x: 0 - marginX, y: 0 - marginY, w: width + marginX * 2, h: height + marginY * 2 };
}

/** What `render_target_sdf_process` dispatches: the processed size, its shift and each flood stride. */
export interface CanvasSdfPlan {
  readonly size: PixelSize;
  /** The flood and read targets' size: `size`, at least 1 each way (`texture_storage.cpp:4189`). */
  readonly textureSize: PixelSize;
  readonly shift: number;
  readonly strides: readonly number[];
}

/** `render_target_sdf_process` (`texture_storage.cpp:4272-4345`): an `SDFScale` is its shift (`:4290`). */
export function canvasSdfPlan(rect: Rect2, scale: number): CanvasSdfPlan {
  const shift = scale;
  const size = { width: rect.w >> shift, height: rect.h >> shift };
  const strides: number[] = [];
  let stride = nextPowerOfTwo(Math.trunc(Math.max(size.width, size.height) / 2));
  while (stride > 0) {
    strides.push(stride);
    stride = Math.trunc(stride / 2);
  }
  const textureSize = { width: Math.max(1, size.width), height: Math.max(1, size.height) };
  return { size, textureSize, shift, strides };
}
