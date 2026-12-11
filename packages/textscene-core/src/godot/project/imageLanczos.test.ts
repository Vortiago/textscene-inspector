import { describe, expect, it } from 'vitest';
import { scaleLanczos } from './imageLanczos';

describe('scaleLanczos', () => {
  it('retains the original bytes when the size already matches', () => {
    const data = Uint8Array.of(12, 34, 56, 78);
    expect(scaleLanczos({ width: 1, height: 1, data }, 1, 1)).toBe(data);
  });

  it('resizes diffuse RGBA8 to the bytes of Godot’s Lanczos filter', () => {
    const data = Uint8Array.from({ length: 64 }, (_, i) => (23 * i + 37) % 256);
    const resized = scaleLanczos({ width: 4, height: 4, data }, 2, 2);
    expect([...resized]).toEqual([
      132, 100, 106, 132, 140, 146, 114, 123, 120, 127, 152, 103, 111, 129, 160, 111,
    ]);
  });
  it('keeps all Lanczos taps when 21 source rows scale to nine', () => {
    const data = Uint8Array.from(
      { length: 32 * 21 * 4 },
      (_, i) => i * 19 + Math.floor(i / 7) * 81 + 9 * (Math.floor(i / 3) + 3)
    );
    const resized = scaleLanczos({ width: 32, height: 21, data }, 17, 9);
    expect([resized[162], resized[163], resized[188], resized[203]]).toEqual([75, 121, 172, 100]);
  });

  it('rounds each Lanczos tap offset in float before division', () => {
    const data = new Uint8Array(103 * 4);
    const greens = [238, 252, 59, 4, 195, 46, 136, 24, 6, 37, 113, 66, 126, 62, 195, 169, 162, 75, 196];
    greens.forEach((value, x) => {
      data[x * 4 + 1] = value;
    });
    // Godot 4.6.3 Image.resize from 103 columns to 19 gives 134 at the first green texel.
    expect(scaleLanczos({ width: 103, height: 1, data }, 19, 1)[1]).toBe(134);
  });
});
