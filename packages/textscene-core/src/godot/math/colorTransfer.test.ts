import { describe, expect, it } from 'vitest';
import { linearChannelToSRGBF32, sRGBChannelToLinearF32 } from './colorTransfer';

describe('Godot’s float32 channel transfers', () => {
  // Measured with Color.srgb_to_linear and Color.linear_to_srgb in Godot 4.6.3.
  it.each([
    [-0.1, -0.00773993832991, -1.29200005531311],
    [0, 0, 0],
    [0.0031308, 0.00024232198484, 0.04044991359115],
    [0.04045, 0.00313080660999, 0.22220548987389],
    [0.5, 0.21404114365578, 0.73535698652267],
    [1, 1, 1],
    [1.25, 1.66594004631042, 1.10279488563538],
  ])('converts channel %s in each direction', (channel, linear, srgb) => {
    expect(sRGBChannelToLinearF32(channel)).toBe(Math.fround(linear));
    expect(linearChannelToSRGBF32(channel)).toBe(Math.fround(srgb));
  });
});
