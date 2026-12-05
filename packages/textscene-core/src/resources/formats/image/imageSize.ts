export interface ImageSize {
  width: number;
  height: number;
}

// HTMLImageElement may have display dimensions that differ from the decoded image.
export function imageSize(image: unknown): ImageSize | undefined {
  const img = image as Partial<{
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
  }> | null;
  if (!img) return undefined;
  const width = img.naturalWidth || img.width || 0;
  const height = img.naturalHeight || img.height || 0;
  return width && height ? { width, height } : undefined;
}

/** `max_dimension` in `image_loader_svg.cpp:94`. */
const SVG_MAX_DIMENSION = 16384;

/** @canonical The raster dimensions of an SVG at a scale (image_loader_svg.cpp:90-102). */
export function svgRasterDimension(extent: number, scale: number): number {
  const rounded = Math.max(1, Math.round(Math.fround(extent * scale)));
  return Math.min(SVG_MAX_DIMENSION, rounded >>> 0);
}
