import { describe, expect, it } from 'vitest';
import { decodeRenderPriority } from './renderPriority';

describe('decodeRenderPriority', () => {
  it('is 0 for a material that writes none', () => {
    expect(decodeRenderPriority({})).toBe(0);
  });

  it.each([-128, -1, 1, 127])('reads %i', (priority) => {
    expect(decodeRenderPriority({ render_priority: String(priority) })).toBe(priority);
  });

  it.each([-129, 128, 1000])(
    'keeps 0 for %i, which the setter refuses (`material.cpp:64-66`)',
    (priority) => {
      expect(decodeRenderPriority({ render_priority: String(priority) })).toBe(0);
    }
  );
});
