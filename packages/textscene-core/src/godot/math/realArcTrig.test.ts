import { expect, it } from 'vitest';
import { realArcTrig } from './realArcTrig';

const float32 = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!;

// Native sinf/cosf bits. At 0x3faa9b00 a one-bit cosine change flips the next reversal axis.
it.each([
  [0, 0, 0x3f800000],
  [0x3f490fd9, 0x3f3504f2, 0x3f3504f4],
  [0x3faa9b00, 0x3f78c98b, 0x3e715bee],
  [0x3fc90fdb, 0x3f800000, 0xb33bbd2e],
  [0x40490fdb, 0xb3bbbd2e, 0xbf800000],
])('matches the native sine and cosine for binary32 angle bits %i', (angle, sine, cosine) => {
  expect(realArcTrig(float32(angle))).toEqual({ sine: float32(sine), cosine: float32(cosine) });
});
