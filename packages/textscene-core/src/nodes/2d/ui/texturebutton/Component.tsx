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
import { useInheritedTextureSampler } from '../../../../r3f/canvasItemTextureSampler';
import { useNodeReference } from '../../../../resources/reading';
import { sampledDraw, useRectTexture, useRectTextureView } from '../../../../r3f/controls/native/rectTexture';
import { useRectTextureSampler } from '../texturerect/rectTexture';
import {
  resolveTextureButtonDrawState,
  resolveTextureButtonSlot,
  textureButtonDraw,
  type TextureButtonSlot,
} from './nativeSolver';
import type { TextureButtonProperties } from './types';
import { useDrawnPixelWindow } from '../../../../r3f/useTextureView';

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
  const normal = useRectTexture(useNodeReference(props.textureNormal, scope), { redraw });
  const pressedTex = useRectTexture(useNodeReference(props.texturePressed, scope), { redraw });
  const hoverTex = useRectTexture(useNodeReference(props.textureHover, scope), { redraw });
  const disabledTex = useRectTexture(useNodeReference(props.textureDisabled, scope), { redraw });

  const bySlot: Record<TextureButtonSlot, ReturnType<typeof useRectTexture>> = {
    textureNormal: normal,
    texturePressed: pressedTex,
    textureHover: hoverTex,
    textureDisabled: disabledTex,
  };
  const drawn = slot ? bySlot[slot] : null;
  const rawTexture = drawn?.texture ?? null;
  const size = drawn?.size;
  const sheetCell = drawn?.sheetCell;
  const isUncut = drawn?.isUncut;
  const isAtlas = !!drawn?.atlasCell;

  const draw = useMemo(
    () =>
      sampledDraw(
        rawTexture,
        size,
        (reported) => textureButtonDraw({ x: rect.w, y: rect.h }, reported, props.stretchMode),
        { sheetCell, asRegion: isUncut, isAtlas, flipH: props.flipH, flipV: props.flipV }
      ),
    [
      rawTexture,
      size,
      rect.w,
      rect.h,
      props.stretchMode,
      sheetCell,
      isUncut,
      isAtlas,
      props.flipH,
      props.flipV,
    ]
  );

  const viewSampler = useRectTextureSampler(draw, sampler, drawn?.canvas, props);
  const drawnTexture = useRectTextureView(drawn, viewSampler);

  useDrawnPixelWindow(drawnTexture, draw?.textureSize);

  if (!draw || !drawnTexture) return null;

  return (
    <PositionedIcon
      rect={{ x: draw.offset.x, y: draw.offset.y, w: draw.size.x, h: draw.size.y }}
      texture={drawnTexture}
      clipUv={sheetCell?.filterClip}
      color={tint.color}
      opacity={tint.opacity}
      renderOrder={renderOrder}
      canvasKey={renderOrder}
    />
  );
}
