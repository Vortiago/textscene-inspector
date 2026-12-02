import { useLayoutEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { Rgba } from '../../godot/math/math';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { CANVAS_GROUP_SHADER } from '../../shaders/canvas/defaultCanvasShader';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { CanvasShaderSlot } from '../canvasShader/CanvasShaderSlot';
import type { CanvasShaderDraw } from '../canvasShader/canvasShaderDraw';
import type { PlaceGroupRect } from './CompositeGroupRect';
import { groupRectCommand, untexturedRect } from './groupRectCommand';
import { canvasGroupRectTag } from './keyedScene';

const CANVAS_GROUP: ShaderText = Object.freeze({
  code: CANVAS_GROUP_SHADER,
  file: "Godot's default canvas group shader",
  parameters: Object.freeze({}),
  textures: Object.freeze({}),
});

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
}

export function TemplateGroupRect({
  finalModulate,
  sampler,
  composite,
  plain,
  buffer,
  place,
}: TemplateGroupRectProps) {
  const compositeSide = useRef<THREE.Object3D>(null);
  const plainSide = useRef<THREE.Object3D>(null);
  const compositeDraw = useRef<CanvasShaderDraw | null>(null);
  const plainDraw = useRef<CanvasShaderDraw | null>(null);
  useLayoutEffect(() => {
    place.current = (rect, isPlain) => {
      const [side, draw, other] = isPlain
        ? [plainSide.current!, plainDraw.current, compositeSide.current!]
        : [compositeSide.current!, compositeDraw.current, plainSide.current!];
      other.visible = false;
      side.visible = rect !== null && draw !== null;
      if (side.visible) draw!.setCommands([groupRectCommand(rect!, side)]);
    };
  }, [place]);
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
      canvasTexture={undefined}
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
