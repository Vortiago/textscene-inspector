/**
 * The one resolver for a Texture2D slot: an image file, a `CanvasTexture`, an `AtlasTexture`,
 * `GradientTexture2D`, `NoiseTexture2D` or `ImageTexture`, each inline or saved as its own resource
 * file at any position of the chain, or a `ViewportTexture`'s live target. The `TEXTURE_2D` kind
 * reads the chain, and this builds the GPU texture from the decoded value. The texture's size is
 * Godot's size for the slot. `inlineTexture2DSize` sizes a slot outside React from the scene's own
 * tables only.
 */

import { VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE } from '../godot/scene/viewportTexture.js';
import { resolveAtlasTexture } from './textures/atlastexture/resolveAtlasTexture';
import type { TextureDrawOptions } from './textures/textureView';
import type { AnimatedTexturePlayer } from './textures/animatedtexture/player';
import { useAnimatedTexture } from './textures/animatedtexture/context';
import { useMemo } from 'react';
import type * as THREE from 'three';
import { useReferencedResource, sameReference, type Read, type ScopedReference } from './reading';
import { texture2DPlaceholder } from './textures/texture2DPlaceholder';
import {
  atlasCellRect,
  atlasRegionInCell,
  atlasTextureLayout,
  atlasTextureSize,
} from './textures/atlastexture/decode';
import type { AtlasTextureData } from './textures/atlastexture/types';
import type { Rect2 } from '../godot/math/rect2';
import { imageSize, type ImageSize } from './formats/image/imagePixels';
import {
  useViewportTextureSlot,
  type ViewportTextureView,
} from './textures/viewporttexture/useViewportTextureSlot';
import { useProceduralTexture } from './useProceduralTexture';
import { useAtlasTextureCrop } from './useAtlasTextureCrop';
import { useResource } from './useResource';
import { TEXTURE_2D } from './textures/texture2d/kind';
import { peelTexture2D } from './textures/texture2d/peel';
import type { CanvasTextureMaps, Texture2D } from './textures/texture2d/types';
import { proceduralTexture2D } from './textures/resolveProceduralTexture';
import { useByValue } from '../r3f/hooks/useByValue';
import { sameData } from '../utils/sameData';
import { useCanvasColorSpace } from '../r3f/canvasColorSpace';

export interface Texture2DResult {
  jobSlot?: object;
  animated?: AnimatedTexturePlayer;
  /** AnimatedTexture::get_image for a reader that builds a copy while drawing. */
  getImage?: () => THREE.Texture | null;
  /**
   * The resolved texture, or null while loading / when there is nothing to show. A ViewportTexture
   * gives its target's view, which every reader shares: a caller never clones or disposes it.
   */
  texture: THREE.Texture | null;
  /**
   * True when the slot never draws: the reference names something this renderer cannot resolve, or
   * a ViewportTexture whose target sits in an unrenderable pass cycle.
   */
  missing: boolean;
  /** The slot names a missing file or unknown resource ID. An existing texture can lack pixels. */
  referenceMissing?: boolean;
  /** True when `missing` is for a ViewportTexture whose target sits in an unrenderable pass cycle. */
  isCyclic?: boolean;
  /** True while the texture, or a file or build it waits on, is still on its way. */
  isArriving: boolean;
  /** Which resource can keep its last image while a replacement builds or uploads. */
  textureOwner?: object;
  /**
   * The size Godot reports for the texture: its image's, an AtlasTexture's region's, 0 by 0 for
   * a ViewportTexture its scene never sets up (`viewport.cpp:150-166`), or the `width` and `height`
   * of a GradientTexture2D with no gradient (`gradient_texture.cpp:400`). Both sample the placeholder.
   * Undefined while there is no texture.
   */
  size?: ImageSize;
  /**
   * Set when the slot reaches a texture whose `get_image()` is null, through any wrapper: a
   * ViewportTexture Godot never sets up (`viewport.cpp:180-186`) or a GradientTexture2D with no
   * gradient (`gradient_texture.cpp:229-233`). `texture` then samples the placeholder.
   */
  hasNoImage?: true;
  /** The CanvasTexture the slot names, directly or in its resource file. */
  canvasTexture?: CanvasTextureSlot;
  /** For an AtlasTexture, where `texture`, the cut cell, lies in its atlas. */
  atlasCell?: AtlasCell;
}

/**
 * A cut cell in its atlas, for a reader that draws as Godot's 3D sprite does: the region alone,
 * sampled from the atlas with the UVs of the atlas (`sprite_3d.cpp:100-150`).
 */
export interface AtlasCell extends AtlasCellRects {
  /** The atlas itself, uncut. */
  sheet: THREE.Texture;
}

export interface AtlasCellRects {
  sheetSize: ImageSize;
  /** The cell in atlas pixels, margin and all. It can reach past the atlas. */
  cell: Rect2;
  /** The rectangle of the cell, in its pixels, that the region fills. */
  region: Rect2;
  /** `filter_clip`, which clamps a rect's UV inside the region. */
  filterClip: boolean;
}

/** A CanvasTexture's maps, which a canvas item lights through. */
export interface CanvasTextureSlot extends CanvasTextureMaps {
  /** The AtlasTexture that draws a cell of this CanvasTexture, which cuts its maps alike. */
  atlas?: CanvasTextureAtlas;
}

/** An AtlasTexture whose atlas is a CanvasTexture, and the size of the diffuse sheet it cuts. */
export interface CanvasTextureAtlas {
  texture: AtlasTextureData;
  sheetSize: ImageSize;
}

/**
 * The texture `reference` names. `view` is the ViewportTexture view the slot samples, and a canvas
 * item's colour slot omits it to sample the view of its canvas's colour space. Null names nothing.
 */
export function useTexture2D(
  reference: ScopedReference | null,
  view?: ViewportTextureView,
  redraw?: unknown,
  options?: TextureDrawOptions
): Texture2DResult {
  const canvasView = useCanvasColorSpace().viewportTextureView;
  const held = useByValue(reference, sameReference);
  const drawInputs = useMemo(() => [held, redraw], [held, redraw]);
  return useDrawnTexture2D(
    held,
    useReferencedResource(reference, TEXTURE_2D),
    view ?? canvasView,
    drawInputs,
    options
  );
}

export function useDrawnTexture2D(
  reference: ScopedReference | null,
  read: Read<Texture2D>,
  view: ViewportTextureView,
  redraw: unknown,
  options?: TextureDrawOptions
): Texture2DResult {
  const drawBase = options?.drawBase ?? true;
  const slot = useDecodedTexture2DSlot(reference, read, view, drawBase ? 'cell' : false);
  const { atlas, source } = slot;
  const player = slot.result.animated;
  const getImage = useMemo(
    () => player && (() => textureSlotImage(player.getImage(), atlas)),
    [player, atlas]
  );
  const cropped = useAtlasTextureCrop(atlas, source, slot.result.animated, drawBase);
  // A sheet still loading, or a zero-area region that Godot's `get_rect_region` also declines,
  // draws nothing and is no resource error.
  const texture = atlas ? cropped : slot.result.texture;
  const size = useReportedSize(texture, atlas, slot.result, redraw);
  const sheet = slot.result.texture;
  const staticSize = player ? undefined : slot.sheetSize;
  // The draw command keeps its atlas cell and geometry until a draw input changes.
  const cellRects = useMemo(
    () => (texture && atlas ? atlasCellRects(atlas, staticSize ?? imageSize(sheet?.image)) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw selects the live sheet dimensions.
    [texture, atlas, sheet, redraw, staticSize]
  );
  const atlasCell = useMemo(() => sheet && cellRects && { ...cellRects, sheet }, [sheet, cellRects]);
  return {
    ...slot.result,
    getImage,
    texture,
    size,
    canvasTexture: slot.canvasTexture,
    ...(atlasCell && { atlasCell }),
  };
}

/** AtlasTexture::get_image cuts the sheet, whereas get_rid returns it whole (atlas_texture.cpp:55,245). */
export function textureSlotImage(
  sheet: THREE.Texture | null,
  atlas: AtlasTextureData | null
): THREE.Texture | null {
  return atlas ? (resolveAtlasTexture(atlas, sheet)?.texture ?? null) : sheet;
}

/** Where the cell `atlas` cuts lies in `sheet`'s image. Undefined for a cell that draws nothing. */
function atlasCellRects(
  atlas: AtlasTextureData,
  sheetSize: ImageSize | undefined
): AtlasCellRects | undefined {
  const layout = sheetSize && atlasTextureLayout(atlas, sheetSize);
  if (!layout) return undefined;
  return {
    sheetSize,
    cell: atlasCellRect(layout),
    region: atlasRegionInCell(layout),
    filterClip: atlas.filterClip,
  };
}

/**
 * The size Godot reports for `texture`, which is `sheet`'s texture or the cell `atlas` cuts from
 * it. Kept while its width and height hold, so a consumer's memo on it holds too.
 */
function useReportedSize(
  texture: THREE.Texture | null,
  atlas: AtlasTextureData | null,
  sheet: Texture2DResult,
  redraw: unknown
): ImageSize | undefined {
  const player = sheet.animated;
  // sprite_2d.cpp:158-170
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only a redraw reads the current frame size.
  const held = useMemo(() => player?.size, [player, redraw, atlas]);
  const sheetSize = held ?? sheet.size ?? imageSize(sheet.texture?.image);
  const size = texture && (atlas ? atlasTextureSize(atlas, sheetSize ?? null) : sheetSize);
  const width = size?.width;
  const height = size?.height;
  return useMemo(
    () => (width === undefined || height === undefined ? undefined : { width, height }),
    [width, height]
  );
}

/** No `size`: a slot read by RID lays nothing out by it, and a shader reads `reportedSize`. */
export interface Texture2DRidResult extends Omit<Texture2DResult, 'size'> {
  /**
   * False when the RID names a CanvasTexture, a canvas object no texture owner holds
   * (`scene/main/canvas_item.cpp:1919-1921`). A sampler bound to it reads Godot's white default
   * (`material_storage.cpp:1094-1096`).
   */
  namesTexture: boolean;
  /** What `get_width` and `get_height` report: an AtlasTexture's region, and none for a CanvasTexture. */
  reportedSize: ImageSize | undefined;
}

/**
 * The texture Godot's `get_rid()` names, for a slot the rendering server reads by RID. An
 * AtlasTexture names its whole sheet there (`scene/resources/atlas_texture.cpp:55-61`).
 */
export function useTexture2DRid(
  reference: ScopedReference | null,
  view: ViewportTextureView,
  options?: TextureDrawOptions
): Texture2DRidResult {
  const { atlas, result, namesCanvasTexture } = useTexture2DSlot(reference, view, options?.drawBase ?? true);
  const reportedSize = useReportedSize(result.texture, atlas, result, undefined);
  return namesCanvasTexture ? CANVAS_TEXTURE_RID : { ...result, namesTexture: true, reportedSize };
}

const NOTHING: Texture2DResult = { texture: null, missing: false, isArriving: false };

const NO_AREA: ImageSize = {
  width: VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE.x,
  height: VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE.y,
};

const CANVAS_TEXTURE_RID: Texture2DRidResult = { ...NOTHING, namesTexture: false, reportedSize: undefined };

interface Texture2DSlot {
  sheetSize?: ImageSize;
  /** The AtlasTexture the slot names, or null for any other form. */
  atlas: AtlasTextureData | null;
  /** The image or procedural texture behind the slot: an AtlasTexture's sheet. */
  source: THREE.Texture | null;
  /** The slot's result with an AtlasTexture's sheet in its place. */
  result: Texture2DResult;
  /** The slot, its resource file or its AtlasTexture's sheet is a CanvasTexture. */
  namesCanvasTexture: boolean;
  sourceForm: NonNullable<ReturnType<typeof peelTexture2D>['source']>['form'] | undefined;
  /**
   * The CanvasTexture the slot or its AtlasTexture's atlas names, which the AtlasTexture draws
   * through (`atlas_texture.cpp:189`). Godot refuses to nest one (`canvas_item.cpp:1787`), so
   * there is at most one.
   */
  canvasTexture: CanvasTextureSlot | undefined;
}

/** The CanvasTexture an AtlasTexture's atlas names, once its diffuse sheet has a size. */
function atlasCanvasTexture(
  maps: CanvasTextureMaps | null,
  atlas: AtlasTextureData | null,
  sheetSize: ImageSize | undefined
): CanvasTextureSlot | undefined {
  if (!maps || !atlas || !sheetSize) return undefined;
  return { ...maps, atlas: { texture: atlas, sheetSize } };
}

function useTexture2DSlot(
  reference: ScopedReference | null,
  view: ViewportTextureView,
  drawBase: boolean | 'cell'
): Texture2DSlot {
  return useDecodedTexture2DSlot(reference, useReferencedResource(reference, TEXTURE_2D), view, drawBase);
}

/** The sheet RID and reported data for an existing, scoped Texture2D read. */
export function useDecodedTexture2DSlot(
  reference: ScopedReference | null,
  read: Read<Texture2D>,
  view: ViewportTextureView,
  drawBase: boolean | 'cell'
): Texture2DSlot {
  const peeled = useMemo(() => peelTexture2D(read), [read]);
  const { atlas, source: decoded } = peeled;

  // A ViewportTexture names a node, not a file, so it comes from the live registry. The hook runs
  // for every slot, as the rules of hooks ask, and idles on a null path.
  const animated = useAnimatedTexture(
    decoded?.form === 'animated' ? decoded : null,
    drawBase === 'cell' ? !atlas : drawBase
  );
  const isViewport = decoded?.form === 'viewport';
  const isSetUp = isViewport && decoded.isSetUp;
  const viewport = useViewportTextureSlot(isSetUp ? decoded.viewportPath : null, view);
  const gradientSize = decoded?.form === 'gradient' && !decoded.gradient ? decoded.texture : null;
  const hasNoImage = (isViewport && !isSetUp) || gradientSize !== null;
  const unconfigured = hasNoImage ? texture2DPlaceholder() : null;

  // Procedural first: the resource describes it, so no file round trip. A gradient resolves in the
  // same tick, a noise texture once its build lands. The procedural cache owns it, and this hook
  // pins it while mounted and never disposes it.
  const lookup = useMemo(() => proceduralTexture2D(decoded), [decoded]);
  const procedural = useProceduralTexture(lookup, reference, decoded?.form, peeled.wrappers);

  const path = decoded?.form === 'file' ? decoded.path : null;
  const loaded = useResource<THREE.Texture>(path ?? '', 'texture');
  const source =
    animated?.proxy ?? unconfigured ?? viewport.texture ?? procedural.texture ?? loaded.value ?? null;
  // By value: `imageSize` builds a new object on every render.
  const sheetSize = useByValue(imageSize(source?.image), sameData);
  const canvasTexture = useMemo(
    () => peeled.canvasTexture ?? atlasCanvasTexture(peeled.sheetCanvasTexture, atlas, sheetSize),
    [peeled, atlas, sheetSize]
  );
  const namesCanvasTexture = peeled.canvasTexture !== null || peeled.sheetCanvasTexture !== null;
  const slot = { atlas, source, sheetSize, namesCanvasTexture, canvasTexture, sourceForm: decoded?.form };

  if (decoded?.form === 'animated')
    return {
      ...slot,
      result: {
        texture: source,
        missing: false,
        isArriving: !animated,
        size: animated?.size,
        animated: animated ?? undefined,
      },
    };

  if (peeled.status !== 'loaded') {
    const referenceMissing =
      read.status === 'unavailable' && (read.reason === 'missing-file' || read.reason === 'unknown-id');
    const result = {
      texture: null,
      missing: peeled.status === 'missing',
      isArriving: peeled.status === 'pending',
      ...(referenceMissing && { referenceMissing }),
    };
    return { ...slot, result };
  }

  // A target arrives after first paint and is no file on its way, so only a cycle stops it.
  if (unconfigured)
    return {
      ...slot,
      result: {
        texture: source,
        missing: false,
        isArriving: false,
        hasNoImage: true,
        size: gradientSize ? { width: gradientSize.width, height: gradientSize.height } : NO_AREA,
      },
    };
  if (isViewport)
    return {
      ...slot,
      result: { texture: source, missing: viewport.cyclic, isCyclic: viewport.cyclic, isArriving: false },
    };
  const sourceMissing = !procedural.claimed && (!path || loaded.status === 'unavailable');
  const isArriving = procedural.claimed ? procedural.building : loaded.status === 'pending' && path !== null;
  const referenceMissing = sourceMissing && read.value?.form === 'file';
  return {
    ...slot,
    result: {
      texture: source,
      missing: sourceMissing,
      isArriving,
      jobSlot: procedural.jobSlot,
      textureOwner: procedural.textureOwner,
      ...(referenceMissing && { referenceMissing }),
    },
  };
}
