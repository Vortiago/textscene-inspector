/**
 * The size Godot reports for a Texture2D slot that the scene text states, for a Control's
 * minimum-size solve and a resource decode, which run outside React. Wrappers peel, an
 * AtlasTexture reports its region, and a ViewportTexture its viewport's size once Godot sets it up.
 */

import { VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE } from '../godot/scene/viewportTexture.js';
import { decodeAnimatedTexture } from './textures/animatedtexture/decode.js';
import { ANIMATED_TEXTURE_TYPE } from './textures/animatedtexture/types.js';
import type { ParsedResource } from '../parser/parsedResource.js';
import type { TscnInternalResource } from '../parser/types.js';
import { peelCanvasTextures, resolveSubResourceRef, unwrapCanvasTextureRef } from './SubResourceResolver.js';
import { atlasTextureSize, decodeAtlasTexture } from './textures/atlastexture/decode.js';
import { GRADIENT_TEXTURE_MAX_SIZE } from '../godot/scene/gradientTexture.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import { propertyWrites } from '../parser/overridePropertyWrites.js';
import { savedImageSize } from './textures/image/decode.js';
import { savedImageOf } from './textures/image/kind.js';
import { parsedResourceTexture } from './textures/parsedResourceTexture.js';
import { isLocalToScene } from './textures/viewporttexture/localToScene.js';
import { VIEWPORT_TEXTURE_TYPE } from './textures/viewporttexture/types.js';

/** Pixel dimensions of a Texture2D slot, as the `Vector2` the rect solver uses. */
export interface Texture2DSize {
  x: number;
  y: number;
}

/** How a size read reaches a ViewportTexture. */
export interface ViewportTextureSizing {
  /** Whether every resource between the node and the slot is local to scene. */
  isHeldLocally: boolean;
  /** The size of the viewport a set-up ViewportTexture names, null while it is unknown. */
  viewportSize: (viewportTexture: TscnInternalResource) => Texture2DSize | null;
}

/** Sizing before Godot sets any ViewportTexture up, as a resource reads while its scene loads. */
const BEFORE_SETUP: ViewportTextureSizing = { isHeldLocally: false, viewportSize: () => null };

export const NO_AREA: Texture2DSize = VIEWPORT_TEXTURE_NO_VIEWPORT_SIZE;

/**
 * The pixel size of a Texture2D slot that the scene states. Null for a form only the loader can
 * size: an image, a wrapper of one, or a resource file (see `extResourceTexture2DSize`).
 */
export function inlineTexture2DSize(
  ref: string | undefined,
  internalResources: readonly TscnInternalResource[],
  sizing: ViewportTextureSizing = BEFORE_SETUP,
  visiting?: Set<TscnInternalResource>
): Texture2DSize | null {
  // Unwrapped before the atlas lookup, as in the hook: the raw ref would answer the sheet's size.
  const peeled = peelCanvasTextures(ref, internalResources);
  const resource = resolveSubResourceRef(peeled.ref, internalResources);
  if (resource?.type === VIEWPORT_TEXTURE_TYPE && peeled.wrappers.length === 0) {
    const isSetUp = sizing.isHeldLocally && isLocalToScene(resource);
    return isSetUp ? sizing.viewportSize(resource) : NO_AREA;
  }
  if (resource?.type !== 'AtlasTexture') return sheetSize(resource, internalResources, visiting);

  // Region plus margin, so a cell reserves the cell's size, and the sheet's on a zero axis.
  const atlas = decodeAtlasTexture(resource.data);
  const sheet = resolveSubResourceRef(
    unwrapCanvasTextureRef(atlas.atlas, internalResources),
    internalResources
  );
  const size = sheetSize(sheet, internalResources, visiting);
  const reported = atlasTextureSize(atlas, size && { width: size.x, height: size.y });
  return reported && { x: reported.width, y: reported.height };
}

/**
 * The size a wrapped texture gives, or null for one only the loader can size. A wrapper forwards no
 * `changed` from a ViewportTexture (`canvas_item.cpp:1786-1796`, `atlas_texture.cpp:70-85`), so a
 * size read through one keeps the 0 it read before Godot set the ViewportTexture up.
 */
function sheetSize(
  resource: TscnInternalResource | undefined,
  internalResources: readonly TscnInternalResource[],
  visiting?: Set<TscnInternalResource>
): Texture2DSize | null {
  if (!resource) return null;
  if (resource.type === ANIMATED_TEXTURE_TYPE) {
    if (visiting?.has(resource)) return null;
    const { textures, startFrame } = decodeAnimatedTexture(resource.data);
    const ref = textures[startFrame];
    if (!ref) return { x: 1, y: 1 };
    const seen = visiting ?? new Set<TscnInternalResource>();
    seen.add(resource);
    return inlineTexture2DSize(ref, internalResources, BEFORE_SETUP, seen);
  }
  if (resource.type === VIEWPORT_TEXTURE_TYPE) return NO_AREA;
  const declared = declaredTexture2DSize(resource.type, resource.data);
  if (declared) return declared;
  // An ImageTexture's size is its image's (`scene/resources/image_texture.cpp:74-75`, `:122-128`).
  if (resource.type !== 'ImageTexture') return null;
  const image = resolveSubResourceRef(resource.data.image, internalResources);
  const size = image?.type === 'Image' ? savedImageSize(savedImageOf(image.data)) : null;
  return size && { x: size.width, y: size.height };
}

/** A procedural texture reports its dimensions before its image exists. */
export function declaredTexture2DSize(
  type: string,
  properties: Readonly<Record<string, string>>
): Texture2DSize | null {
  const strip = type === 'CurveTexture' || type === 'CurveXYZTexture' || type === 'GradientTexture1D';
  const gradient = type === 'GradientTexture2D' || type === 'GradientTexture1D';
  if (!strip && !gradient && type !== 'NoiseTexture2D') return null;

  // curve_texture.cpp:52-64,195-207; gradient_texture.cpp:143-150,323-340; noise_texture_2d.cpp:242-259
  const size = strip ? { x: 256, y: 1 } : gradient ? { x: 64, y: 64 } : { x: 512, y: 512 };
  const minimum = strip && !gradient ? 32 : 1;
  const maximum = gradient ? GRADIENT_TEXTURE_MAX_SIZE : strip ? 4096 : Infinity;
  for (const [key, raw] of propertyWrites(properties)) {
    if (key !== 'width' && (strip || key !== 'height')) continue;
    const next = fileInt32Argument(raw);
    if (next !== undefined && next >= minimum && next <= maximum) size[key === 'width' ? 'x' : 'y'] = next;
  }
  return size;
}

/**
 * The pixel size of an `ExtResource` slot from its parsed resource file, for a caller with a
 * synchronous cache instead of hooks. Null for a file that holds no texture the scene could state inline.
 */
export function extResourceTexture2DSize(
  parsed: ParsedResource,
  sizing: ViewportTextureSizing = BEFORE_SETUP
): Texture2DSize | null {
  const saved = parsedResourceTexture(parsed);
  return inlineTexture2DSize(saved.ref, saved.internalResources, sizing);
}
