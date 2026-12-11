import { describe, expect, it } from 'vitest';
import {
  scaleLanczos,
  solveMetallic,
  specGlossToMetalBaseColor,
  specGlossToRoughMetal,
} from './gltfSpecGloss';

const diffuse = {
  width: 2,
  height: 2,
  data: Uint8Array.of(255, 0, 0, 255, 128, 96, 32, 64, 0, 0, 0, 100, 48, 72, 92, 127),
};
const specular = {
  width: 2,
  height: 2,
  data: Uint8Array.of(0, 0, 0, 255, 140, 175, 80, 128, 255, 255, 255, 0, 64, 32, 92, 64),
};
const white = { r: 1, g: 1, b: 1, a: 1 };

describe('Godot specular-glossiness conversion', () => {
  it.each([
    [0.04, 0],
    [0.5, 0.651132],
    [1, 1],
  ] as const)('solves the metallic fraction at specular brightness %s', (s, expected) => {
    expect(solveMetallic(0.5, s, 1 - s)).toBeCloseTo(expected, 4);
  });

  it('keeps the diffuse colour of a dielectric and the specular colour of a metal', () => {
    const color = { r: 0.3, g: 0.6, b: 0.7, a: 0.25 };
    const out = { ...white };
    expect(specGlossToMetalBaseColor({ r: 0.04, g: 0.04, b: 0.04, a: 1 }, color, out)).toBe(0);
    expect(out).toEqual({ r: Math.fround(0.3), g: Math.fround(0.6), b: Math.fround(0.7), a: 0.25 });
    expect(specGlossToMetalBaseColor(white, color, out)).toBeCloseTo(1);
    expect(out.r).toBeCloseTo(1);
    expect(out.a).toBe(0.25);
  });

  it('writes the RGBA8 albedo and rough-metal images of a Godot 4.6.3 import', () => {
    const result = specGlossToRoughMetal(diffuse, specular, white, 0.5);
    expect([...result.albedo]).toEqual([
      255, 0, 0, 255, 176, 180, 76, 64, 254, 254, 254, 100, 54, 74, 102, 127,
    ]);
    expect([...result.roughMetal]).toEqual([
      255, 127, 0, 255, 255, 191, 203, 255, 255, 255, 254, 255, 255, 223, 52, 255,
    ]);
    expect([result.hasMetal, result.hasRoughness]).toEqual([true, true]);
  });

  it('omits both maps when each specular pixel is black and opaque even with a gloss factor', () => {
    const black = { width: 1, height: 1, data: Uint8Array.of(0, 0, 0, 255) };
    const result = specGlossToRoughMetal(black, black, white, 0.5);
    expect([result.hasMetal, result.hasRoughness]).toEqual([false, false]);
  });

  it('resizes diffuse RGBA8 to the bytes of Godot’s Lanczos filter', () => {
    const data = Uint8Array.from({ length: 64 }, (_, i) => (23 * i + 37) % 256);
    const resized = scaleLanczos({ width: 4, height: 4, data }, 2, 2);
    expect([...resized]).toEqual([
      132, 100, 106, 132, 140, 146, 114, 123, 120, 127, 152, 103, 111, 129, 160, 111,
    ]);
  });
});
