/**
 * The texture a Node2D canvas item draws, as one hook: `useTexture2D` for the slot, and the
 * sampler its CanvasTexture draws with. A node passes `canvasTexture` on to `CanvasItem2D`, which
 * lights the item through the maps. A tile run, which lights its own mesh, mounts a
 * `CanvasItemSurfaceSource` for it. `canvasItemTexture.conformance.test.ts` fails a canvas item
 * that loads its texture any other way, so a new one cannot forget the maps.
 */

import { useMemo } from 'react';
import type { Node2DProperties } from '../nodes/base/node2d/types';
import type { ScopedReference } from '../resources/reading';
import type { CanvasMaps } from '../shaders/canvas/canvasTexture';
import { useTexture2D, type CanvasTextureSlot, type Texture2DResult } from '../resources/useTexture2D';
import {
  useCanvasTextureSampler,
  useNode2DTextureSampler,
  type CanvasItemTextureSampler,
} from './canvasItemTextureSampler';

/** A CanvasTexture and the sampler it draws with, which its normal and specular maps share. */
export interface CanvasItemTexture {
  slot: CanvasTextureSlot;
  sampler: CanvasItemTextureSampler;
  /** The maps a padded tile atlas samples in place of the slot's, null for a map the slot lacks. */
  readonly paddedMaps?: Pick<CanvasMaps, 'normal' | 'specular'>;
}

export interface CanvasItemTextureResult extends Omit<Texture2DResult, 'canvasTexture'> {
  /** The sampler the texture draws with: the CanvasTexture's own filter and repeat win over the item's. */
  sampler: CanvasItemTextureSampler;
  /** Undefined while the slot names no CanvasTexture. */
  canvasTexture: CanvasItemTexture | undefined;
}

export function useCanvasItemTexture(
  props: Pick<Node2DProperties, 'texture_filter' | 'texture_repeat'>,
  reference: ScopedReference | null,
  redraw?: unknown
): CanvasItemTextureResult {
  return useCanvasItemTextureSampledBy(useNode2DTextureSampler(props), reference, { redraw });
}

/** `useCanvasItemTexture` for a resolved sampler. `readsImage` is for a caller that copies the pixels. */
export function useCanvasItemTextureSampledBy(
  itemSampler: CanvasItemTextureSampler,
  reference: ScopedReference | null,
  { redraw, readsImage = false }: { redraw?: unknown; readsImage?: boolean } = {}
): CanvasItemTextureResult {
  // No view: the slot samples the view of its canvas's colour space.
  const { canvasTexture: slot, ...drawn } = useTexture2D(reference, undefined, redraw, {
    drawBase: false,
    samplePlaceholderSheet: true,
    bindsCanvasTexture: !readsImage,
  });
  const sampler = useCanvasTextureSampler(itemSampler, slot?.texture);
  // Memoised, so a consumer that memoises on it holds across renders.
  const canvasTexture = useMemo(() => slot && { slot, sampler }, [slot, sampler]);
  const textureOwner = drawn.texture ? (drawn.textureOwner ?? drawn.texture) : undefined;
  return { ...drawn, sampler, canvasTexture, textureOwner };
}
