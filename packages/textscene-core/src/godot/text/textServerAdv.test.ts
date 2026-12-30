import { describe, expect, it } from 'vitest';
import { fontTextureSidePx } from './textServerAdv';

describe('fontTextureSidePx (text_server_adv.cpp:871-878)', () => {
  it('is 256 px at least', () => {
    expect([0, 16, 32].map(fontTextureSidePx)).toEqual([256, 256, 256]);
  });

  it('is the power of two that holds eight times the font size', () => {
    expect([33, 64, 65].map(fontTextureSidePx)).toEqual([512, 512, 1024]);
  });

  it('is 1024 px at most', () => {
    expect([129, 1000].map(fontTextureSidePx)).toEqual([1024, 1024]);
  });
});
