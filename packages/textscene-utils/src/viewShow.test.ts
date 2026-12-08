import { describe, expect, it } from 'vitest';
import { assertShow } from './viewShow.js';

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
