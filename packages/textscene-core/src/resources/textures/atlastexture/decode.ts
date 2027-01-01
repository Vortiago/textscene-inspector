import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { storedReal } from '../../../godot/math/real.js';
import { parseOptionalRect2 } from '../../../parser/valueParsers';
import type { AtlasRect, AtlasTextureData, AtlasTextureLayout, AtlasTextureRead } from './types';
import type { ImageSize } from '../../formats/image/imagePixels.js';
import { rect2Intersection, type Rect2 } from '../../../godot/math/rect2';

const ZERO_RECT: AtlasRect = { x: 0, y: 0, width: 0, height: 0 };

/**
 * Read an `AtlasTexture` block's properties. Every default is the one Godot's
 * own member initialisers install (`atlas_texture.h:42-45`): a zero `region`, a
 * zero `margin`, `filter_clip = false`.
 */
export function decodeAtlasTexture(properties: Record<string, string>): AtlasTextureData {
  return {
    atlas: properties.atlas ?? null,
    region: rect(properties.region, 'AtlasTexture region'),
    margin: rect(properties.margin, 'AtlasTexture margin'),
    filterClip: boolSlotValue(properties.filter_clip) === true,
  };
}

/** @canonical A rounded atlas region extent, atlas_texture.cpp:97 */
export function roundedAtlasExtent(value: number): number {
  return Math.floor(storedReal(value));
}

function reportedExtent(region: number, margin: number, sheet: number | undefined): number | undefined {
  const extent = roundedAtlasExtent(region);
  return extent === 0 ? sheet : Math.trunc(storedReal(extent + storedReal(margin))) || 0;
}

/**
 * The size `tex` reports: its region's plus its margin, and the atlas's on a zero axis
 * (`get_width`/`get_height` :32-52). Null when a zero axis needs `atlasSize` and it is null.
 */
export function atlasTextureSize(
  tex: AtlasTextureData,
  atlasSize: { width: number; height: number } | null
): { width: number; height: number } | null {
  const width = reportedExtent(tex.region.width, tex.margin.width, atlasSize?.width);
  const height = reportedExtent(tex.region.height, tex.margin.height, atlasSize?.height);
  return width === undefined || height === undefined ? null : { width, height };
}

// canvas.glsl:653,677
export function atlasTextureOnSheet(tex: AtlasTextureData, from: ImageSize, to: ImageSize): AtlasTextureData {
  if (from.width === to.width && from.height === to.height) return tex;
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const scaled = (rect: AtlasRect): AtlasRect => ({
    x: rect.x * sx,
    y: rect.y * sy,
    width: rect.width * sx,
    height: rect.height * sy,
  });
  return { ...tex, region: scaled(tex.region), margin: scaled(tex.margin) };
}

// atlas_texture.cpp:126-137,158-163,245-256
export function atlasTextureLayout(
  tex: AtlasTextureData,
  atlasSize: ImageSize | null,
  sampling: AtlasTextureRead | 'sheet' = 'crop'
): AtlasTextureLayout | null {
  const size = atlasTextureSize(tex, atlasSize);
  if (!size) return null;
  const { width, height } = size;
  // A zero axis samples the whole atlas, which is then the reported size too.
  const sourceW = roundedAtlasExtent(tex.region.width) || width;
  const sourceH = roundedAtlasExtent(tex.region.height) || height;
  if (sourceW <= 0 || sourceH <= 0) return null;
  if (sampling === 'image') return atlasSize && imageLayout(tex.region, sourceW, sourceH, atlasSize);
  // Only a CPU crop needs storage of the reported size, atlas_texture.cpp:158-163,193-204.
  if (sampling === 'crop' && (width <= 0 || height <= 0)) return null;

  return {
    width,
    height,
    // A pixel crop starts on a whole texel. Sampling the sheet keeps the floating UV, :97,205.
    source: {
      x: sampling === 'sheet' ? tex.region.x : Math.floor(tex.region.x),
      y: sampling === 'sheet' ? tex.region.y : Math.floor(tex.region.y),
      width: sourceW,
      height: sourceH,
    },
    // `draw` composes the region at `margin.position` inside the reported box
    // (:163); the rest of the box is empty.
    dest: { x: tex.margin.x, y: tex.margin.y },
  };
}

// image.cpp:3067-3106
function imageLayout(region: AtlasRect, width: number, height: number, sheet: ImageSize): AtlasTextureLayout {
  const x = Math.trunc(region.x);
  const y = Math.trunc(region.y);
  const clipped = rect2Intersection(
    { x, y, w: width, h: height },
    { x: 0, y: 0, w: sheet.width, h: sheet.height }
  );
  return {
    width,
    height,
    source: { x: clipped.x, y: clipped.y, width: clipped.w, height: clipped.h },
    dest: { x: Math.max(0, -x), y: Math.max(0, -y) },
  };
}

/**
 * The rectangle of the atlas, in its pixels, that the box `layout` reports covers: the region,
 * moved back and grown by the margin. It can reach past the atlas.
 */
export function atlasCellRect({ width, height, source, dest }: AtlasTextureLayout): Rect2 {
  return { x: source.x - dest.x, y: source.y - dest.y, w: width, h: height };
}

/**
 * The rectangle of the cell, in its pixels, that the region fills: the only part Godot draws
 * (`get_rect_region` :193-219). The rest of the cell is margin.
 */
export function atlasRegionInCell({ source, dest }: AtlasTextureLayout): Rect2 {
  return { x: dest.x, y: dest.y, w: source.width, h: source.height };
}

function rect(value: string | undefined, context: string): AtlasRect {
  if (value === undefined) return ZERO_RECT;
  const parsed = parseOptionalRect2(value, context);
  if (!parsed) return ZERO_RECT;
  return {
    x: storedReal(parsed.x),
    y: storedReal(parsed.y),
    width: storedReal(parsed.width),
    height: storedReal(parsed.height),
  };
}
