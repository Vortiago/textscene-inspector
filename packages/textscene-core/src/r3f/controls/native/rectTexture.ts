import type * as THREE from 'three';
import type { Vector2 } from '../../../godot/math/vector';
import { imageSize, type ImageSize } from '../../../resources/formats/image/imagePixels';
import { atlasTextureSize } from '../../../resources/textures/atlastexture/decode';
import type { AtlasTextureData } from '../../../resources/textures/atlastexture/types';
import { useTexture2D, type AtlasCell } from '../../../resources/useTexture2D';
import type { ViewSampler } from '../../../resources/textures/textureView';
import { useOwnedTextureView } from '../../useTextureView';
import type { ScopedReference } from '../../../resources/reading';
import { atlasRectRegion } from '../../canvasShader/canvasCommands';
import { ZERO_RECT, type Rect2 } from '../../../godot/math/rect2';
import type { Rect2Value } from '../../../parser/valueParsers';
import type { SampledDraw, TextureRectDraw } from '../../../nodes/2d/ui/texturerect/nativeSolver';

export interface RectFlip {
  flipH: boolean;
  flipV: boolean;
}

/** @canonical Resolve the texture and any uncut atlas cell for a native control rectangle */
export function useRectTexture(
  reference: ScopedReference | null,
  {
    redraw,
    drawBase = false,
    drawPolygon = false,
  }: { redraw?: unknown; drawBase?: boolean; drawPolygon?: boolean } = {}
) {
  const {
    texture,
    size,
    atlasCell,
    placeholderSheetSize,
    canvasTexture,
    missing,
    textureOwner,
    uncutAtlas,
    polygonSheetSize,
  } = useTexture2D(reference, undefined, redraw, {
    drawBase,
    samplePlaceholderSheet: true,
    sampling: drawPolygon ? 'polygon' : 'canvas',
  });
  const isUncut = !!placeholderSheetSize || !!uncutAtlas;
  return {
    texture,
    textureOwner: textureOwner ?? texture ?? undefined,
    missing,
    size,
    atlasCell,
    uncutAtlas,
    polygonSheetSize,
    sheetCell: placeholderSheetSize && atlasCell,
    /** Whether the image is not cut to the reported size. */
    isUncut,
    canvas: isUncut || drawPolygon ? canvasTexture?.texture : undefined,
  };
}

/** @canonical The size a texture reports whose image has the size `sheet`, uncut or not */
export function reportedSizeOf(sheet: ImageSize | undefined, uncutAtlas: AtlasTextureData | undefined) {
  return sheet && uncutAtlas ? (atlasTextureSize(uncutAtlas, sheet) ?? undefined) : sheet;
}

/** @canonical Keep a control's last complete view only while the same texture binding uploads */
export function useRectTextureView(
  binding: Pick<ReturnType<typeof useRectTexture>, 'texture' | 'textureOwner'> | null,
  sampler: ViewSampler | null | undefined
) {
  return useOwnedTextureView(binding?.texture, sampler, binding?.textureOwner);
}

/** @canonical A nine-patch destination and source after the texture's get_rect_region */
export function ninePatchRegion(
  rect: Rect2,
  region: Rect2Value | undefined,
  sheetCell: AtlasCell | undefined
) {
  // style_box_texture.cpp:170, nine_patch_rect.cpp:44
  const source = region ? { x: region.x, y: region.y, w: region.width, h: region.height } : ZERO_RECT;
  const placed = sheetCell && atlasRectRegion({ rect, source, clipUv: false }, sheetCell);
  const sampled = placed?.source ?? source;
  return {
    rect: placed?.rect ?? rect,
    regionOffset: sampled,
    regionSize: { x: sampled.w, y: sampled.h },
  };
}

interface RegionDraw {
  offset: Vector2;
  size: Vector2;
  region: Rect2;
}

/** @canonical Clip a native control's draw to its uncut atlas cell */
export function drawOnSheet(
  { offset, size, region }: RegionDraw,
  cell: AtlasCell,
  flip?: Partial<RectFlip>
): RegionDraw | null {
  const rect = {
    x: offset.x,
    y: offset.y,
    w: flip?.flipH ? -size.x : size.x,
    h: flip?.flipV ? -size.y : size.y,
  };
  const draw = atlasRectRegion({ rect, source: region, clipUv: false }, cell);
  if (!draw) return null;
  // The caller applies `flip` to the UV window, so the size keeps only the sign that the draw gave it.
  return {
    offset: { x: draw.rect.x, y: draw.rect.y },
    size: { x: flip?.flipH ? 0 - draw.rect.w : draw.rect.w, y: flip?.flipV ? 0 - draw.rect.h : draw.rect.h },
    region: draw.source,
  };
}

/** @canonical Place a native texture draw by its reported size and sample its image pixels */
export function sampledDraw(
  texture: THREE.Texture | null,
  reported: ImageSize | undefined,
  layOut: (reportedSize: Vector2) => TextureRectDraw,
  options?: Partial<RectFlip> & {
    sheetCell?: AtlasCell;
    /** For an uncut image: a TextureButton draws a region even of the whole, a TextureRect does not. */
    asRegion?: boolean;
    isAtlas?: boolean;
  }
): SampledDraw | null {
  const sampled = imageSize(texture?.image);
  if (!sampled || !reported) return null;
  const textureSize = { x: sampled.width, y: sampled.height };
  const laidOut = layOut({ x: reported.width, y: reported.height });
  // `AtlasTexture::draw_rect` (`atlas_texture.cpp:166-178`)
  const draw = options?.isAtlas ? { ...laidOut, tile: false } : laidOut;
  // texture_rect.cpp:95-99, texture_button.cpp:181-188,233-237, atlas_texture.cpp:166-189
  if (!options?.sheetCell && (!options?.asRegion || draw.tile)) return { textureSize, ...draw };
  const region = draw.region ?? { x: 0, y: 0, w: reported.width, h: reported.height };
  const placed = { ...draw, region };
  if (!options.sheetCell) return { textureSize, ...placed };
  const onSheet = drawOnSheet(placed, options.sheetCell, options);
  return onSheet && { textureSize, ...onSheet, tile: false };
}
