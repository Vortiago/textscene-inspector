/**
 * `<TextureButton>`: the native (WebGL canvas) painter, one `<ControlQuad>` placed by
 * `textureButtonDraw` and textured from the slot `resolveTextureButtonSlot` picks, prepared as
 * TextureRect's, through `rectTextureSampler`. Tint is the walker's `tint` as is, like TextureRect,
 * and `useInheritedTextureSampler` resolves the sampler. The walker owns the transform.
 */

import { useMemo } from 'react';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { sameData } from '../../../../utils/sameData';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import {
  useCanvasItemViewSampler,
  useInheritedTextureSampler,
} from '../../../../r3f/canvasItemTextureSampler';
import { useTexture2D, type Texture2DResult } from '../../../../resources/useTexture2D';
import { useNodeReference } from '../../../../resources/reading';
import { rectTextureSampler, sampledDraw } from '../texturerect/rectTexture';
import {
  resolveTextureButtonDrawState,
  resolveTextureButtonSlot,
  textureButtonDraw,
  type TextureButtonSlot,
} from './nativeSolver';
import type { TextureButtonProperties } from './types';
import { useDrawnPixelWindow, useOwnedTextureView } from '../../../../r3f/useTextureView';

export function TextureButton({ solveNode, tint, rect, renderOrder }: NativeControlComponentProps) {
  const props = painterView<TextureButtonProperties>(solveNode);
  const state = resolveTextureButtonDrawState(props);
  const slot = resolveTextureButtonSlot(props, state);

  const sampler = useInheritedTextureSampler(props.textureFilter, props.textureRepeat);

  // The node's own scope, not the ambient provider's: a TextureButton that
  // arrived through an instanced sub-scene names ids from that scene.
  const scope = solveNode.resources;
  const redraw = useByValue([rect.w, rect.h, props.stretchMode, props.flipH, props.flipV, slot], sameData);
  // Every hook call is unconditional, since hooks cannot branch on `slot`. A plain
  // lookup then picks the result that draws. `texture_focused` needs focus, which a
  // static preview never holds, and `texture_click_mask` only hit-tests, so neither loads.
  const normal = useTexture2D(useNodeReference(props.textureNormal, scope), undefined, redraw, {
    drawBase: false,
  });
  const pressedTex = useTexture2D(useNodeReference(props.texturePressed, scope), undefined, redraw, {
    drawBase: false,
  });
  const hoverTex = useTexture2D(useNodeReference(props.textureHover, scope), undefined, redraw, {
    drawBase: false,
  });
  const disabledTex = useTexture2D(useNodeReference(props.textureDisabled, scope), undefined, redraw, {
    drawBase: false,
  });

  const bySlot: Record<TextureButtonSlot, Texture2DResult> = {
    textureNormal: normal,
    texturePressed: pressedTex,
    textureHover: hoverTex,
    textureDisabled: disabledTex,
  };
  const drawn = slot ? bySlot[slot] : null;
  const rawTexture = drawn?.texture ?? null;
  const size = drawn?.size;

  const draw = useMemo(
    () =>
      sampledDraw(rawTexture, size, (reported) =>
        textureButtonDraw({ x: rect.w, y: rect.h }, reported, props.stretchMode)
      ),
    [rawTexture, size, rect.w, rect.h, props.stretchMode]
  );

  const viewSampler = useCanvasItemViewSampler(sampler);
  const drawnTexture = useOwnedTextureView(
    rawTexture,
    draw &&
      rectTextureSampler(draw, viewSampler, {
        flipH: props.flipH === true,
        flipV: props.flipV === true,
      })
  );

  useDrawnPixelWindow(drawnTexture, draw?.textureSize);

  if (!draw || !drawnTexture) return null;

  return (
    <PositionedIcon
      rect={{ x: draw.offset.x, y: draw.offset.y, w: draw.size.x, h: draw.size.y }}
      texture={drawnTexture}
      color={tint.color}
      opacity={tint.opacity}
      renderOrder={renderOrder}
      canvasKey={renderOrder}
    />
  );
}
