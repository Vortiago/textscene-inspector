import { describe, expect, it } from 'vitest';
import { CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX } from '../../../godot/rendering/canvasPolyline.js';
import { snappedItemOrigin as snappedVertex } from '../../../godot/rendering/pixelSnap';
import { hairlineQuadStartPx } from './hairline';

describe('hairlineQuadStartPx', () => {
  // A two-point line at y 39 lights row 38, the pixel before the tie (renderer_canvas_cull.cpp:754-763).
  it('starts the quad half a pixel before the line, so it covers the row Godot lights', () => {
    expect(hairlineQuadStartPx(39, false)).toBe(38.5);
  });

  it('covers the same row where the vertices of the quad snap to pixels', () => {
    const start = hairlineQuadStartPx(39, true);
    expect([snappedVertex(start), snappedVertex(start + 1)]).toEqual([38, 39]);
  });

  it('follows the snapped line from a fraction', () => {
    expect(snappedVertex(hairlineQuadStartPx(38.6, true))).toBe(38);
    expect(snappedVertex(hairlineQuadStartPx(38.4, true))).toBe(37);
  });

  it('is one pixel thick, the default width of draw_line', () => {
    expect(CANVAS_DRAW_LINE_HAIRLINE_THICKNESS_PX).toBe(1);
  });
});
