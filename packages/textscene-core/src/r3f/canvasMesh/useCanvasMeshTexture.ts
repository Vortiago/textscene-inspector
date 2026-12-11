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
import { useWindowedCanvas2DTexture } from '../canvas2DTextureDecode';
import { useAnimatedPixelRect } from '../useTextureView';
import { frameRectPx, type SpriteFrameProps } from '../spriteFrame';
import type { UvWindow } from '../uvWindow';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { textureState, type CanvasMeshTextureState } from './canvasMeshTextureState';

/** The texture as it loaded, for a window that depends on it. */
export interface LoadedCanvasMeshTexture {
  source: THREE.Texture | null;
  size: ImageSize | undefined;
  hasNoImage: boolean;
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
    /** The view the material samples. Null unless 'ready'. */
    view: THREE.Texture | null;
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
    size,
    missing,
    isCyclic = false,
    isArriving,
    hasNoImage,
    sampler,
    canvasTexture,
    atlasCell,
  } = useCanvasItemTexture(props, reference, redraw);
  const window = useMemo(
    () => windowOf?.({ source, size, hasNoImage: hasNoImage ?? false }) ?? null,
    [windowOf, source, size, hasNoImage]
  );
  const view = useWindowedCanvas2DTexture(source, sampler, window);
  const pixelRect = useMemo(() => spriteFrame && size && frameRectPx(size, spriteFrame), [size, spriteFrame]);
  useAnimatedPixelRect(view, pixelRect);
  const state = textureState({
    missing,
    isCyclic,
    hasView: view !== null,
    isArriving,
    hasSource: source !== null,
  });
  return useMemo(
    () => ({
      state,
      size: state === 'ready' ? size : undefined,
      [DRAWN_TEXTURE]: {
        view: state === 'ready' ? view : null,
        canvasTexture,
        source: state === 'ready' ? source : null,
        sampler,
        atlasCell,
      },
    }),
    [state, size, view, canvasTexture, source, sampler, atlasCell]
  );
}
