import { SVG_MAX_DIMENSION } from '../../../godot/import/imageSourceFormat.js';

export interface ImageSize {
  width: number;
  height: number;
}

// HTMLImageElement may have display dimensions that differ from the decoded image.
export function imageSize(image: unknown): ImageSize | undefined {
  return imageSizeInto({ width: 0, height: 0 }, image);
}

/**
 * The decoded size in `out`, or undefined when the image has no dimensions.
 * @perFrame
 */
export function imageSizeInto(out: ImageSize, image: unknown): ImageSize | undefined {
  const img = image as Partial<{
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
  }> | null;
  if (!img) return undefined;
  const width = img.naturalWidth || img.width || 0;
  const height = img.naturalHeight || img.height || 0;
  if (!width || !height) return undefined;
  out.width = width;
  out.height = height;
  return out;
}

/** @canonical The raster dimensions of an SVG at a scale (image_loader_svg.cpp:90-102). */
export function svgRasterDimension(extent: number, scale: number): number {
  const rounded = Math.max(1, Math.round(Math.fround(extent * scale)));
  return Math.min(SVG_MAX_DIMENSION, rounded >>> 0);
}
