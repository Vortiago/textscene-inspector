const { fround } = Math;

// color.h:192-198
export function sRGBChannelToLinearF32(channel: number): number {
  const c = fround(channel);
  return c < fround(0.04045)
    ? fround(c * fround(1 / 12.92))
    : fround(Math.pow(fround((c + 0.055) * (1 / (1 + 0.055))), fround(2.4)));
}

// color.h:199-204
export function linearChannelToSRGBF32(channel: number): number {
  const c = fround(channel);
  return c < fround(0.0031308)
    ? fround(fround(12.92) * c)
    : fround((1 + 0.055) * fround(Math.pow(c, fround(1 / 2.4))) - 0.055);
}
