import { describe, expect, it } from 'vitest';
import { assertShow, DEFAULT_QUALITY, withQuality, type ViewQuality } from './viewShow.js';

describe('assertShow', () => {
  it('accepts a known key with a boolean', () => {
    expect(() => assertShow({ grid: true })).not.toThrow();
  });

  it.each(['toString', 'constructor'])('refuses %s, which is no key of show', (key) => {
    expect(() => assertShow(JSON.parse(`{"${key}": true}`) as object)).toThrow(
      `expected a key of show, got "${key}"`
    );
  });
});

describe('withQuality', () => {
  it('keeps untouched overrides and leaves the base unchanged', () => {
    const base = withQuality(DEFAULT_QUALITY, { shadows: false });
    expect(withQuality(base, { renderScale: 0.5, shadows: undefined })).toEqual({
      ...base,
      renderScale: 0.5,
    });
    expect(base.renderScale).toBe(1);
    expect(DEFAULT_QUALITY.shadows).toBe(true);
  });

  it.each([0, -1, 1.1, NaN, Infinity])('rejects invalid scale %s', (renderScale) => {
    expect(() => withQuality(DEFAULT_QUALITY, { renderScale })).toThrow('quality.renderScale');
  });

  it('rejects invalid switches', () => {
    expect(() => withQuality(DEFAULT_QUALITY, { fog: 1 } as unknown as ViewQuality)).toThrow('quality.fog');
    expect(() => withQuality(DEFAULT_QUALITY, { shader: false } as unknown as ViewQuality)).toThrow('key');
  });
});
