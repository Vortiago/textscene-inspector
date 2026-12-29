import type * as THREE from 'three';
import { CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX } from '../../../godot/rendering/canvasPolyline';
import { CanvasItemGroup } from '../../components/CanvasItemGroup';
import { useSnaps2DVerticesToPixel } from '../../contexts/PixelSnapContext';
import { ControlQuad } from './controlQuad';
import { hairlineQuadStartPx } from './hairline';

interface HairlineQuadProps {
  axis: 'horizontal' | 'vertical';
  /** The line's place on its cross axis. */
  atPx: number;
  /** Where the line starts along its own axis. */
  startPx?: number;
  lengthPx: number;
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
}

/** @canonical Draw a `draw_line` without a width inside a native control */
export function HairlineQuad({ axis, atPx, startPx = 0, lengthPx, ...paint }: HairlineQuadProps) {
  const crossPx = hairlineQuadStartPx(atPx, useSnaps2DVerticesToPixel());
  const isVertical = axis === 'vertical';
  return (
    <CanvasItemGroup position={isVertical ? [crossPx, -startPx, 0] : [startPx, -crossPx, 0]}>
      <ControlQuad
        width={isVertical ? CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX : lengthPx}
        height={isVertical ? lengthPx : CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX}
        {...paint}
      />
    </CanvasItemGroup>
  );
}
