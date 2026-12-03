import { useLayoutEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { Rgba } from '../../godot/math/math';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { CANVAS_GROUP } from '../canvasShader/defaultShaders';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { CanvasShaderSlot } from '../canvasShader/CanvasShaderSlot';
import type { CanvasShaderDraw } from '../canvasShader/canvasShaderDraw';
import type { PlaceGroupRect } from './CompositeGroupRect';
import { groupRectCommand, untexturedRect } from './groupRectCommand';
import { canvasGroupRectTag } from './keyedScene';

/** The rect before the first fit: the pass replaces it before any frame draws it. */
const UNFITTED = [untexturedRect({ x: 0, y: 0, w: 1, h: 1 })];

interface TemplateGroupRectProps {
  /** `Item::final_modulate` of the group, in sRGB. */
  finalModulate: Rgba;
  sampler: CanvasItemTextureSampler;
  /** The shader of the composite, or null for Godot's default canvas group shader. */
  composite: ShaderText | null;
  /** The shader of the plain rect, the item's shader in force. */
  plain: ShaderText;
  /** The texture of the group's buffer, which the composite reads as its screen texture. */
  buffer: THREE.Texture;
  place: { current: PlaceGroupRect };
  /** Places the classic rect, which draws while a side's shader loads or is refused. */
  fallback: { readonly current: PlaceGroupRect };
}

export function TemplateGroupRect({
  finalModulate,
  sampler,
  composite,
  plain,
  buffer,
  place,
  fallback,
}: TemplateGroupRectProps) {
  const compositeSide = useRef<THREE.Object3D>(null);
  const plainSide = useRef<THREE.Object3D>(null);
  const compositeDraw = useRef<CanvasShaderDraw | null>(null);
  const plainDraw = useRef<CanvasShaderDraw | null>(null);
  useLayoutEffect(() => {
    place.current = (rect, isPlain) => {
      const [side, draw] = isPlain
        ? [plainSide.current!, plainDraw.current]
        : [compositeSide.current!, compositeDraw.current];
      compositeSide.current!.visible = false;
      plainSide.current!.visible = false;
      fallback.current(draw ? null : rect, isPlain);
      if (!draw || !rect) return;
      side.visible = true;
      draw.setCommands([groupRectCommand(rect, side)]);
    };
  }, [place, fallback]);
  const tag = useMemo(canvasGroupRectTag, []);
  const slot = (
    shader: ShaderText,
    drawRef: { current: CanvasShaderDraw | null },
    screenTexture?: THREE.Texture
  ) => (
    <CanvasShaderSlot
      shader={shader}
      commands={UNFITTED}
      texture={null}
      sampler={sampler}
      finalModulate={finalModulate}
      firstOrder={0}
      screenTexture={screenTexture}
      drawRef={drawRef}
      fallback={null}
    />
  );

  // Hidden until the pass fits them. Object3Ds, not Groups: three takes the group order from the item's key.
  return (
    <>
      <object3D ref={compositeSide} visible={false} userData={tag}>
        {slot(composite ?? CANVAS_GROUP, compositeDraw, buffer)}
      </object3D>
      <object3D ref={plainSide} visible={false} userData={tag}>
        {slot(plain, plainDraw)}
      </object3D>
    </>
  );
}
