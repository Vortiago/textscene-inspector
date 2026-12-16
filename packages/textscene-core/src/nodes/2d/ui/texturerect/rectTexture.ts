/**
 * How a TextureRect or TextureButton samples its view of the shared texture: the item's sampler and
 * the draw's UV window.
 */

import * as THREE from 'three';
import type { ViewSampler } from '../../../../resources/textures/textureView';
import type { CanvasTextureData } from '../../../../resources/textures/canvastexture/types';
import { CanvasItemTextureRepeat } from '../../../../godot/scene/canvasItem';
import {
  useCanvasItemViewSampler,
  useCanvasTextureSampler,
  type CanvasItemTextureSampler,
} from '../../../../r3f/canvasItemTextureSampler';
import type { RectFlip } from '../../../../r3f/controls/native/rectTexture';
import { textureRectUvWindow, type SampledDraw } from './nativeSolver';

/** @canonical Apply the CanvasTexture's sampler to a control's texture rectangle */
export function useRectTextureSampler(
  draw: SampledDraw | null,
  sampler: CanvasItemTextureSampler,
  canvas: CanvasTextureData | undefined,
  { flipH = false, flipV = false }: Partial<RectFlip>
) {
  const view = useCanvasItemViewSampler(useCanvasTextureSampler(sampler, canvas));
  return draw && rectTextureSampler(draw, view, { flipH, flipV }, canvas?.textureRepeat);
}

export function rectTextureSampler(
  draw: SampledDraw,
  itemSampler: ViewSampler,
  { flipH, flipV }: RectFlip,
  repeat: CanvasTextureData['textureRepeat'] = CanvasItemTextureRepeat.PARENT_NODE
): ViewSampler {
  const window = textureRectUvWindow(draw, flipH, flipV);
  // renderer_canvas_render_rd.cpp:2420-2443, texture_storage.cpp:738-742
  return draw.tile && repeat === CanvasItemTextureRepeat.PARENT_NODE
    ? { ...itemSampler, wrap: THREE.RepeatWrapping, window }
    : { ...itemSampler, window };
}
