import { describe, expect, it } from 'vitest';
import {
  canvasLayersVisible,
  DEFAULT_CANVAS_CULL_MASK,
  DEFAULT_VISIBILITY_LAYER,
  requireCanvasLayer,
} from './canvasCull';

describe('requireCanvasLayer', () => {
  it('adds a distinct mask without changing the layers a sibling inherits', () => {
    const parent = [3, 4];
    expect(requireCanvasLayer(parent, 1)).toEqual([3, 4, 1]);
    expect(parent).toEqual([3, 4]);
  });

  it('keeps a zero mask even though it blocks every descendant', () => {
    expect(requireCanvasLayer([1], 0)).toEqual([1, 0]);
  });

  it('shares the default list across roots and reuses an existing requirement at any depth', () => {
    const root = requireCanvasLayer([], DEFAULT_VISIBILITY_LAYER);
    expect(root).toEqual([1]);
    expect(requireCanvasLayer([], 1)).toBe(root);
    const parent = requireCanvasLayer(root, 2);
    expect(requireCanvasLayer(parent, 1)).toBe(parent);
  });
});

describe('canvasLayersVisible', () => {
  it('allows the item and each ancestor to match different viewport bits', () => {
    expect(canvasLayersVisible(7, 4, [1, 2])).toBe(true);
    expect(canvasLayersVisible(5, 4, [3, 6])).toBe(true);
  });

  it('rejects a miss anywhere in the chain, including an empty mask', () => {
    expect(canvasLayersVisible(3, 4, [1, 2])).toBe(false);
    expect(canvasLayersVisible(6, 4, [1, 2])).toBe(false);
    expect(canvasLayersVisible(0, 1, [])).toBe(false);
    expect(canvasLayersVisible(DEFAULT_CANVAS_CULL_MASK, 1, [0])).toBe(false);
  });

  it('includes the high bit of a 32-bit mask without exposing it to a narrower viewport', () => {
    expect(canvasLayersVisible(DEFAULT_CANVAS_CULL_MASK, 0x80000000, [1])).toBe(true);
    expect(canvasLayersVisible(0x7fffffff, 1, [0x80000000])).toBe(false);
  });
});
