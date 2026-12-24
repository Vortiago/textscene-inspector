import { describe, expect, it } from 'vitest';
import { loopsUnderOverride } from './loopOverride';

describe('loopsUnderOverride', () => {
  it("'once' never repeats, even when the authored clip loops", () => {
    expect(loopsUnderOverride('once', true)).toBe(false);
  });

  it("'once' stays non-repeating when the authored clip already doesn't loop", () => {
    expect(loopsUnderOverride('once', false)).toBe(false);
  });

  it("'loop' always repeats, even when the authored clip doesn't loop", () => {
    expect(loopsUnderOverride('loop', false)).toBe(true);
  });

  it("'loop' stays repeating when the authored clip already loops", () => {
    expect(loopsUnderOverride('loop', true)).toBe(true);
  });

  it("'auto' passes the authored loop flag through unchanged (true)", () => {
    expect(loopsUnderOverride('auto', true)).toBe(true);
  });

  it("'auto' passes the authored loop flag through unchanged (false)", () => {
    expect(loopsUnderOverride('auto', false)).toBe(false);
  });
});
