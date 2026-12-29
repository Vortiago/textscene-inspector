import { CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX } from '../../../godot/rendering/canvasPolyline';

/**
 * A quad centred on the line covers the pixel Godot lights, under the top-left tie rule (ADR-0057).
 * @canonical Where the quad of a hairline `draw_line` at `atPx` starts on its cross axis
 */
export function hairlineQuadStartPx(atPx: number, snapsVertices: boolean): number {
  // A snapped line always ties, and Vulkan lights the pixel before a tie.
  if (snapsVertices) return atPx - CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX;
  return atPx - CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX / 2;
}
