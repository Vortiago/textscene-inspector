import { describe, expect, it } from 'vitest';
import { sameWordsAt } from './sameWordsAt.js';

describe('sameWordsAt', () => {
  it('checks the whole record at the given word offset', () => {
    const held = Uint32Array.of(2, 4, 6, 8);
    expect(sameWordsAt(held, 1, Uint32Array.of(4, 6))).toBe(true);
    expect(sameWordsAt(held, 1, Uint32Array.of(4, 8))).toBe(false);
    expect(sameWordsAt(held, 1, Uint32Array.of(2, 6))).toBe(false);
  });

  it('rejects a record that runs past the end of a buffer', () => {
    expect(sameWordsAt(Uint32Array.of(1, 2), 1, Uint32Array.of(2, 0))).toBe(false);
  });

  it('compares the bits of light masks and distinguishes the two signs of zero', () => {
    const held = new Uint32Array(Float32Array.of(-0).buffer);
    expect(sameWordsAt(held, 0, Uint32Array.of(0))).toBe(false);
    expect(sameWordsAt(held, 0, Uint32Array.of(0x80000000))).toBe(true);
    const mask = Uint32Array.of(0xffffffff);
    expect(sameWordsAt(mask, 0, mask.slice())).toBe(true);
    expect(sameWordsAt(mask, 0, Uint32Array.of(0xfffffffe))).toBe(false);
  });

  it('accepts the empty interval at the end of a buffer', () => {
    expect(sameWordsAt(Uint32Array.of(1), 1, new Uint32Array())).toBe(true);
  });
});
