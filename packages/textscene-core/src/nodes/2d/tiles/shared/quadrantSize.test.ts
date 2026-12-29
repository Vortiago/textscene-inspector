import { describe, expect, it } from 'vitest';
import { quadrantSizeOr } from './quadrantSize';

describe('quadrantSizeOr', () => {
  it('reads the size the file writes', () => {
    expect(quadrantSizeOr('4', 16)).toBe(4);
  });

  it('keeps the current size where the file writes none', () => {
    expect(quadrantSizeOr(undefined, 16)).toBe(16);
  });

  it.each(['0', '-3'])('keeps the current size for %s, which the setter refuses', (value) => {
    expect(quadrantSizeOr(value, 8)).toBe(8);
  });
});
