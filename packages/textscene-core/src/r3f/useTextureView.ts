/**
 * The draw-site half of a texture view: a consumer states the sampler it needs and draws the
 * texture it gets back, which the hook has made once, uploaded in bands where large, and frees once
 * nothing draws it.
 */

import { useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import {
  ownedTextureView,
  sameViewSampler,
  textureView,
  viewToRelease,
  type ViewSampler,
} from '../resources/textures/textureView';
import { useByValue } from './hooks/useByValue';
import { AnimatedTextureProxy } from '../resources/textures/animatedtexture/proxy';
import { imageSize } from '../resources/formats/image/imageSize';
import { hasChangingBacking } from '../shaders/uniforms/changingBacking';
import { useTiledUpload } from './tiledUpload/useTiledUpload';
import { useDisposeOnRelease } from './useDisposeOnRelease';
import { isLiveTarget } from './liveTargets';
import { useUvWindow } from './useUvWindow';
import { canvasRegionUvWindow, FULL_UV_WINDOW, type UvWindow } from './uvWindow';
import type { Rect2 } from '../godot/math/rect2';
import type { Vector2 } from '../godot/math/vector';

/**
 * `source` as `sampler` samples it: the source itself when it already does, else one clone. Null
 * without a source, and the source itself without a sampler. A sampler is compared by value, so a
 * render that states the same values keeps the view and uploads nothing.
 *
 * @canonical A texture view a component draws
 *   `useOwnedTextureView` for a consumer that writes the clone.
 */
export function useTextureView(
  source: THREE.Texture | null | undefined,
  sampler: ViewSampler | null | undefined,
  owner?: object
): THREE.Texture | null {
  return useView(source, sampler, sharedView, owner);
}

/**
 * `useTextureView` that always draws a clone, which the consumer may write, as a sprite moves its
 * window to the next frame. Null without a source or a sampler: a consumer with nothing to sample
 * states none.
 */
export function useOwnedTextureView(
  source: THREE.Texture | null | undefined,
  sampler: ViewSampler | null | undefined,
  owner?: object
): THREE.Texture | null {
  return useView(source, sampler, ownedView, owner);
}

type MakeView = (source: THREE.Texture, sampler: ViewSampler | null | undefined) => THREE.Texture | null;

/** @canonical Size of a retained static image, excluding live copies and players */
export function retainedImageSize(source: THREE.Texture | null | undefined, view: THREE.Texture | null) {
  return source &&
    view &&
    view.source !== source.source &&
    !source.isRenderTargetTexture &&
    !hasChangingBacking(source)
    ? imageSize(view.image)
    : undefined;
}

function resolveWindow(
  window: UvWindow | Rect2 | null,
  source: THREE.Texture | null | undefined,
  view: THREE.Texture | null = null
) {
  if (!window || 'repeat' in window) return window;
  const size = retainedImageSize(source, view) ?? imageSize(source?.image);
  return size ? canvasRegionUvWindow(window, { x: size.width, y: size.height }) : FULL_UV_WINDOW;
}

/**
 * `useOwnedTextureView` that shows `window`. A clone takes the window by a write, so a moving window
 * keeps the clone. A live target takes it in the sampler, so only a reader whose window or sampler
 * differs from the target's reads its own copy, which may be of the window's cell and shows the
 * window in the cell's own coordinates. A null `window` is `useOwnedTextureView`: the view as it is.
 */
export function useWindowedTextureView(
  source: THREE.Texture | null | undefined,
  sampler: ViewSampler | null | undefined,
  window: UvWindow | Rect2 | null,
  owner?: object
): THREE.Texture | null {
  const isLive = source ? isLiveTarget(source) : false;
  const liveWindow = isLive && resolveWindow(window, source);
  const view = useOwnedTextureView(
    source,
    sampler && liveWindow ? { ...sampler, window: liveWindow } : sampler,
    owner
  );
  useUvWindow(view, isLive ? null : resolveWindow(window, source, view));
  return view;
}

/** Keeps a draw command's source pixels fixed as the backing image changes dimensions. */
export function useDrawnPixelWindow(
  view: THREE.Texture | null,
  size: Vector2 | null | undefined,
  window?: UvWindow | null
): void {
  const { repeat, offset } =
    window ?? (view instanceof AnimatedTextureProxy ? view.request?.window : undefined) ?? FULL_UV_WINDOW;
  const rect =
    view instanceof AnimatedTextureProxy && size?.x && size.y
      ? {
          x: offset.x * size.x,
          y: (1 - offset.y - repeat.y) * size.y,
          w: repeat.x * size.x,
          h: repeat.y * size.y,
        }
      : undefined;
  useAnimatedPixelRect(view, rect);
}

/** Applies a recorded source rectangle whenever the sampler's backing image changes. */
export function useAnimatedPixelRect(view: THREE.Texture | null, rect: Rect2 | undefined): void {
  const { x, y, w, h } = rect ?? {};
  useLayoutEffect(() => {
    if (
      !(view instanceof AnimatedTextureProxy) ||
      x === undefined ||
      y === undefined ||
      w === undefined ||
      h === undefined
    )
      return undefined;
    view.setPixelRect({ x, y, w, h });
    return () => view.setPixelRect(undefined);
  }, [view, x, y, w, h]);
}

const sharedView: MakeView = (source, sampler) => (sampler ? textureView(source, sampler, true) : source);

const ownedView: MakeView = (source, sampler) => (sampler ? ownedTextureView(source, sampler, true) : null);

function useView(
  source: THREE.Texture | null | undefined,
  sampler: ViewSampler | null | undefined,
  make: MakeView,
  owner?: object
): THREE.Texture | null {
  const stated = useByValue(sampler, sameViewSampler);
  const view = useMemo(() => (source ? make(source, stated) : null), [source, stated, make]);
  return useDrawnView(view, owner);
}

/**
 * Both the view and the texture on screen are held: a texture is freed once it is neither, so the
 * previous view keeps drawing while a large new one uploads.
 */
function useDrawnView(view: THREE.Texture | null, owner?: object): THREE.Texture | null {
  useLayoutEffect(() => (view instanceof AnimatedTextureProxy ? view.hold() : undefined), [view]);
  const drawn = useTiledUpload(view, owner);
  useDisposeOnRelease(viewToRelease(view));
  // One hold per object: the drawn texture is the view itself except while a new one uploads.
  useDisposeOnRelease(drawn === view ? null : viewToRelease(drawn));
  return drawn;
}
