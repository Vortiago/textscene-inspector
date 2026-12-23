import type { AtlasCell } from '../../resources/useTexture2D';
/**
 * The texture of a canvas mesh drawer: loaded through `useCanvasItemTexture`, viewed in the
 * canvas's texture colour space and windowed for a sprite frame. A drawer reads the load state and
 * the size, which its geometry needs. The view and the CanvasTexture stay for `CanvasMeshBody`.
 */

import { useMemo } from 'react';
import type * as THREE from 'three';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import type { ScopedReference } from '../../resources/reading';
import type { ImageSize } from '../../resources/formats/image/imagePixels';
import { useCanvasItemTexture, type CanvasItemTexture } from '../canvasItemTexture';
import type { Rect2 } from '../../godot/math/rect2';
import { frameRectPx, type SpriteFrameProps } from '../spriteFrame';
import type { UvWindow } from '../uvWindow';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { textureState, type CanvasMeshTextureState } from './canvasMeshTextureState';

/** The texture as it loaded, for a window that depends on it. */
export interface LoadedCanvasMeshTexture {
  source: THREE.Texture | null;
  size: ImageSize | undefined;
  /** Whether the image is not cut to `size`. */
  isUncut: boolean;
}

export interface CanvasMeshTextureSlot {
  /** The texture the item draws. Null is an item with no texture. */
  reference: ScopedReference | null;
  /** Pixel rectangle selected by the sprite's frame and region. */
  spriteFrame?: SpriteFrameProps;
  /** Changing this draw input recaptures an animated image's dimensions. */
  redraw?: unknown;
  /** The window of the texture to show, for a sprite frame. Absent shows the whole texture. Keep it stable. */
  windowOf?: (loaded: LoadedCanvasMeshTexture) => UvWindow;
}

/** The key of what only `CanvasMeshBody` reads. */
export const DRAWN_TEXTURE: unique symbol = Symbol('drawnTexture');

export interface CanvasMeshTexture {
  readonly state: CanvasMeshTextureState;
  /** The reported size, for a drawer that builds UVs or a quad from it. Undefined unless 'ready'. */
  readonly size: ImageSize | undefined;
  readonly [DRAWN_TEXTURE]: {
    textureOwner?: object;
    jobSlot?: object;
    /** The UV window and animated image region used only by the mesh material. */
    window: UvWindow | null;
    pixelRect: Rect2 | undefined;
    /** The CanvasTexture whose maps light the item. */
    canvasTexture: CanvasItemTexture | undefined;
    /** The whole texture, unwindowed, which a canvas_item shader samples. Null unless 'ready'. */
    source: THREE.Texture | null;
    /** The item's effective filter and repeat. */
    sampler: CanvasItemTextureSampler;
    /** For an AtlasTexture, where `source` lies in its atlas. */
    atlasCell: AtlasCell | undefined;
  };
}

/** @canonical The texture of a Node2D canvas mesh drawer, with its load state */
export function useCanvasMeshTexture(
  props: Pick<Node2DProperties, 'texture_filter' | 'texture_repeat'>,
  { reference, windowOf, spriteFrame, redraw }: CanvasMeshTextureSlot
): CanvasMeshTexture {
  const {
    texture: source,
    textureOwner,
    jobSlot,
    size,
    missing,
    isCyclic = false,
    isArriving,
    hasNoImage = false,
    uncutAtlas,
    sampler,
    canvasTexture,
    atlasCell,
  } = useCanvasItemTexture(props, reference, redraw);
  const isUncut = hasNoImage || uncutAtlas !== undefined;
  const window = useMemo(
    () => windowOf?.({ source, size, isUncut }) ?? null,
    [windowOf, source, size, isUncut]
  );
  const pixelRect = useMemo(() => spriteFrame && size && frameRectPx(size, spriteFrame), [size, spriteFrame]);
  const state = textureState({
    missing,
    isCyclic,
    isArriving,
    hasSource: source !== null,
  });
  return useMemo(
    () => ({
      state,
      size: state === 'ready' ? size : undefined,
      [DRAWN_TEXTURE]: {
        textureOwner,
        jobSlot,
        window,
        pixelRect,
        canvasTexture,
        source: state === 'ready' ? source : null,
        sampler,
        atlasCell,
      },
    }),
    [state, size, window, pixelRect, canvasTexture, source, sampler, atlasCell, textureOwner, jobSlot]
  );
}
