/**
 * `<TextureRect>`: the native (WebGL canvas) painter, one `<ControlQuad>` placed by the `stretch_mode`
 * math in `nativeSolver.ts` and textured through `useTexture2D`, so an image file and a procedural
 * texture arrive alike. Tint is the walker's `tint` as is, since TextureRect has no `color`. The
 * walker owns the transform, and `index.r3f.ts` registers the minimum size.
 */

import { useMemo } from 'react';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { sameData } from '../../../../utils/sameData';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { useInheritedTextureSampler } from '../../../../r3f/canvasItemTextureSampler';
import { useNodeReference } from '../../../../resources/reading';
import { textureRectDraw } from './nativeSolver';
import { sampledDraw, useRectTexture, useRectTextureView } from '../../../../r3f/controls/native/rectTexture';
import { useRectTextureSampler } from './rectTexture';
import type { TextureRectProperties } from './types';
import { useDrawnPixelWindow } from '../../../../r3f/useTextureView';

export function TextureRect({ solveNode, tint, rect, renderOrder }: NativeControlComponentProps) {
  const props = painterView<TextureRectProperties>(solveNode);
  // Walks PARENT_NODE up to the nearest ancestor naming a value. The walker folds the same
  // way, but the fold is idempotent, so repeating it keeps this painter correct on its own.
  const sampler = useInheritedTextureSampler(props.textureFilter, props.textureRepeat);

  // The node's own scope, not the ambient provider's: a TextureRect that
  // arrived through an instanced sub-scene names ids from that scene.
  const scope = solveNode.resources;
  const redraw = useByValue([rect.w, rect.h, props.stretchMode, props.flipH, props.flipV], sameData);
  const binding = useRectTexture(useNodeReference(props.texture, scope), { redraw });
  const { texture: rawTexture, size, atlasCell, sheetCell, canvas } = binding;
  const isAtlas = !!atlasCell;

  const draw = useMemo(
    () =>
      sampledDraw(
        rawTexture,
        size,
        (reported) => textureRectDraw({ x: rect.w, y: rect.h }, reported, props.stretchMode),
        { sheetCell, isAtlas, flipH: props.flipH, flipV: props.flipV }
      ),
    [rawTexture, size, rect.w, rect.h, props.stretchMode, sheetCell, isAtlas, props.flipH, props.flipV]
  );

  const viewSampler = useRectTextureSampler(draw, sampler, canvas, props);
  const drawnTexture = useRectTextureView(binding, viewSampler);

  useDrawnPixelWindow(
    drawnTexture,
    draw && (draw.tile || draw.region || atlasCell) ? draw.textureSize : undefined
  );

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
