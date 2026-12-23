import { useMemo } from 'react';
import * as THREE from 'three';
import { useWindowedCanvas2DTexture } from '../../canvas2DTextureDecode';
import { canvasRegionUvWindow, FULL_UV_WINDOW, regionUvWindow } from '../../uvWindow';
import { useUvWindow } from '../../useUvWindow';
import { atlasDraw, atlasRectRegion } from '../../canvasShader/canvasCommands';
import { applyViewSampler } from '../../../resources/textures/textureView';
import { retainedImageSize, useWindowedTextureView } from '../../useTextureView';
import {
  useCanvasItemViewSampler,
  useCanvasTextureSampler,
  useInheritedTextureSampler,
} from '../../canvasItemTextureSampler';
import { CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import { holdsResource } from '../../../godot/scene/resourceLiteral';
import { useViewportAnisotropy } from '../../viewportAnisotropy';
import { useDisposeOnRelease } from '../../useDisposeOnRelease';
import { referenceHeldBy, type ScopedReference } from '../../../resources/reading';
import type { AtlasCell } from '../../../resources/useTexture2D';
import { imageSize } from '../../../resources/formats/image/imagePixels';
import { roundedAtlasExtent } from '../../../resources/textures/atlastexture/decode';
import { storedReal } from '../../../godot/math/real';
import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext';
import { scaledIconSizeOf } from './scaledSvgIcon';
import { themeIconSource } from './themeIconSource';
import { urlTexture } from '../../../resources/formats/image/urlTexture';
import type { SolveNode } from './solveTree';
import { reportedSizeOf, useRectTexture } from './rectTexture';

/**
 * A vendored icon's pixels come from `themeIconSource` at the project's theme scale, sampled with the
 * owner's filter and repeat. `null` allocates nothing: hook order is fixed, so a conditionally drawn
 * icon (the SplitContainer grabber, hidden by the default `autohide`) would decode an image it never draws.
 */
function useOptionalIconTexture(dataUrl: string | null, repeat?: number): THREE.Texture | null {
  const viewSampler = useCanvasItemViewSampler(useInheritedTextureSampler(undefined, repeat));
  const { themeScale } = useProjectSettings();
  const texture = useMemo(() => {
    if (dataUrl === null) return null;
    // The loader bypasses `res://`, so the canvas sampler and its colour space go on here.
    return applyViewSampler(urlTexture(themeIconSource(dataUrl, themeScale)), viewSampler);
  }, [dataUrl, themeScale, viewSampler]);
  useDisposeOnRelease(texture);
  useViewportAnisotropy(texture);
  return texture;
}

type IconDraw = 'draw' | 'draw_rect' | 'draw_rect_region';

export interface IconView {
  texture: THREE.Texture;
  size?: Vector2;
  atlas?: { cell: AtlasCell; rect: Rect2; scaleFrom?: Vector2; clipUv: boolean };
}

// The source of a scaled draw can be nonempty even when get_size() is zero, atlas_texture.cpp:198-204.
function iconDrawSize(size: Vector2, cell: AtlasCell | undefined) {
  return cell && size.x === 0 && size.y === 0 ? { x: cell.region.w, y: cell.region.h } : size;
}

// atlas_texture.cpp:158-189, item_list.cpp:1580-1585
function iconRegion(method: IconDraw, size: Vector2, cell: AtlasCell | undefined, region?: Rect2) {
  if (method === 'draw' && cell) return atlasDraw(cell);
  const rect = { x: 0, y: 0, w: size.x, h: size.y };
  const source = region ? { ...rect, x: storedReal(region.x), y: storedReal(region.y) } : rect;
  const draw = { rect, source, clipUv: false };
  return cell ? atlasRectRegion(draw, cell) : draw;
}

// RichTextLabel wraps a region in an AtlasTexture before padding, rich_text_label.cpp:1092,4221.
function iconSize(size: Vector2, region: Rect2 | undefined): Vector2 {
  return region
    ? { x: roundedAtlasExtent(region.w) || size.x, y: roundedAtlasExtent(region.h) || size.y }
    : size;
}

/** `renderer_canvas_cull.cpp:1539` */
function tiledRegion({ x: w, y: h }: Vector2): Rect2 {
  return { x: 0, y: 0, w: Math.abs(w), h: Math.abs(h) };
}

/** @canonical An icon override, undefined when absent and null while it cannot draw */
export function useIconOverride(
  icon: ScopedReference | undefined,
  method: IconDraw = 'draw',
  options?: { tiledSize: Vector2 } | { region: Rect2 | undefined }
): IconView | null | undefined {
  const reference =
    icon && holdsResource(icon.ref)
      ? referenceHeldBy(icon.ref, icon.resources, icon.isHeldLocally, icon.origin)
      : null;
  const { texture, size, atlasCell, sheetCell, isUncut, uncutAtlas, canvas, missing, textureOwner } =
    useRectTexture(reference, { drawBase: true });
  const framed = !!options && 'region' in options;
  // `atlas_texture.cpp:166-178`, `renderer_canvas_render_rd.cpp:2420-2443`
  const tiled = atlasCell || framed || !options ? undefined : tiledRegion(options.tiledSize);
  const repeat = tiled ? CanvasItemTextureRepeat.ENABLED : undefined;
  const sampler = useCanvasTextureSampler(useInheritedTextureSampler(undefined, repeat), canvas);
  const region =
    framed && options.region && options.region.w > 0 && options.region.h > 0 ? options.region : undefined;
  const naturalSize = size && iconSize({ x: size.width, y: size.height }, region);
  const drawSize = naturalSize && iconDrawSize(naturalSize, sheetCell);
  const draw =
    drawSize && (region || (isUncut && (sheetCell || method === 'draw_rect_region')))
      ? iconRegion(method, drawSize, sheetCell, region)
      : undefined;
  const view = useWindowedCanvas2DTexture(
    texture,
    sampler,
    draw?.source ?? tiled ?? (isUncut || framed ? FULL_UV_WINDOW : null),
    textureOwner
  );
  if (!reference || missing) return undefined;
  if (!view || draw === null || (framed && (!size?.width || !size.height))) return null;
  const atlas = sheetCell &&
    draw && {
      cell: sheetCell,
      rect: draw.rect,
      scaleFrom: method === 'draw' ? undefined : drawSize,
      clipUv: draw.clipUv,
    };
  const held = reportedSizeOf(retainedImageSize(texture, view), uncutAtlas);
  return {
    texture: view,
    size: held ? iconSize({ x: held.width, y: held.height }, region) : naturalSize,
    atlas,
  };
}

/** @canonical A native icon's texture view and placement for the Texture2D method its owner calls */
export function useNodeIcon(
  icon: ScopedReference | undefined,
  vendoredUrl: string | null,
  method: IconDraw = 'draw'
): IconView | null {
  const override = useIconOverride(icon, method);
  const fallback = useOptionalIconTexture(override === undefined ? vendoredUrl : null);
  return fallback ? { texture: fallback } : (override ?? null);
}

/** @canonical Repeat a native icon over `tiledSize`, or stretch it without one */
export function useTiledNodeIcon(
  icon: ScopedReference | undefined,
  vendoredUrl: string | null,
  authoredSize: Vector2,
  tiledSize: Vector2 | undefined
): IconView | null {
  const override = useIconOverride(icon, 'draw_rect', tiledSize && { tiledSize });
  const fallback = useOptionalIconTexture(
    override === undefined ? vendoredUrl : null,
    tiledSize ? CanvasItemTextureRepeat.ENABLED : undefined
  );
  const { themeScale } = useProjectSettings();
  // The image of a default icon has no size until its data URL loads.
  const vendoredSize = scaledIconSizeOf(authoredSize, themeScale);
  useUvWindow(fallback, tiledSize ? regionUvWindow(tiledRegion(tiledSize), vendoredSize) : null);
  return fallback ? { texture: fallback } : (override ?? null);
}

/**
 * The theme icon `name` of `n`: its theme's texture, else the default icon a parent pushed under that
 * name (`SolveNode.defaultIcons`), else `vendoredUrl`, the class's own default.
 */
export function useThemeIcon(
  n: Pick<SolveNode, 'icons' | 'defaultIcons'>,
  name: string,
  vendoredUrl: string,
  method: IconDraw = 'draw'
): IconView | null {
  return useNodeIcon(n.icons[name], n.defaultIcons?.[name] ?? vendoredUrl, method);
}

/** @canonical A second draw_rect of a naturally drawn icon, sharing its sheet and sampler */
export function useIconRectVariant(icon: IconView | null): IconView | null {
  const cell = icon?.atlas?.cell;
  const source = icon?.texture;
  const variant = useMemo(() => {
    if (!cell || !source) return undefined;
    const { w, h } = cell.cell;
    const size = { x: w, y: h };
    const scaleFrom = iconDrawSize(size, cell);
    const draw = iconRegion('draw_rect', scaleFrom, cell);
    if (!draw) return null;
    // A margin can extend outside the reported size. Only draw_rect cuts it, atlas_texture.cpp:158-178.
    const clipped = draw.source.w !== cell.region.w || draw.source.h !== cell.region.h;
    const image = clipped && imageSize(source.image);
    const window = image ? canvasRegionUvWindow(draw.source, { x: image.width, y: image.height }) : null;
    return { window, size, atlas: { cell, rect: draw.rect, scaleFrom, clipUv: draw.clipUv } };
  }, [cell, source]);
  const copy = variant?.window ? source : null;
  const view = useWindowedTextureView(
    copy,
    copy ? { colorSpace: copy.colorSpace as THREE.ColorSpace } : null,
    variant?.window ?? null
  );
  if (variant === undefined) return icon;
  if (!variant || !source) return null;
  return { texture: view ?? source, size: variant.size, atlas: variant.atlas };
}
