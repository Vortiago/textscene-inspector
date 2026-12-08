import { describe, expect, it } from 'vitest';
import { hairlineQuadStartPx } from './hairline';

describe('hairlineQuadStartPx', () => {
  // A two-point line at y 39 lights row 38, the pixel before the tie (renderer_canvas_cull.cpp:754-763).
  it('starts the quad half a pixel before the line, so it covers the row Godot lights', () => {
    expect(hairlineQuadStartPx(39)).toBe(38.5);
  });
});
