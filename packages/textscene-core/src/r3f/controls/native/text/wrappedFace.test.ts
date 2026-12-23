import { describe, expect, it } from 'vitest';
import type { FontMetrics } from './fontMetrics';
import { OPEN_SANS_FONT_METRICS } from './openSansFontMetrics';
import { wrappedFace } from './wrappedFace';

const BASELINE = { baselineOffset: { value: 0.5 } };

describe('wrappedFace', () => {
  it('sets its own properties over the face, and reads every other one through it', () => {
    const wrapped = wrappedFace(OPEN_SANS_FONT_METRICS, new Map(), 'half', BASELINE);
    expect(wrapped.baselineOffset).toBe(0.5);
    expect(wrapped.ascent).toBe(OPEN_SANS_FONT_METRICS.ascent);
  });

  it('answers the same wrapper for a key it has built', () => {
    const wrappers = new Map<string, FontMetrics>();
    const first = wrappedFace(OPEN_SANS_FONT_METRICS, wrappers, 'half', BASELINE);
    expect(wrappedFace(OPEN_SANS_FONT_METRICS, wrappers, 'half', BASELINE)).toBe(first);
  });

  it('answers a wrapper of its own for another key', () => {
    const wrappers = new Map<string, FontMetrics>();
    const first = wrappedFace(OPEN_SANS_FONT_METRICS, wrappers, 'half', BASELINE);
    const unset = { baselineOffset: { value: undefined } };
    expect(wrappedFace(OPEN_SANS_FONT_METRICS, wrappers, 'none', unset)).not.toBe(first);
  });

  it('leaves the face as it was', () => {
    wrappedFace(OPEN_SANS_FONT_METRICS, new Map(), 'half', BASELINE);
    expect(OPEN_SANS_FONT_METRICS.baselineOffset).toBeUndefined();
  });
});
