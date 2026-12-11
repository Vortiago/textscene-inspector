import { describe, expect, it } from 'vitest';
import { specGlossToRoughMetal } from './gltfSpecGloss';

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
  const whitePixel = { width: 1, height: 1, data: Uint8Array.of(255, 255, 255, 255) };
  it.each([
    [0.04, 0],
    [0.5, 122],
    [1, 254],
  ] as const)('stores the metallic fraction at specular brightness %s', (value, expected) => {
    const color = { r: value, g: value, b: value, a: 1 };
    const converted = specGlossToRoughMetal(whitePixel, whitePixel, color, 1);
    expect(converted.roughMetal[2]).toBe(expected);
  });

  it('keeps the diffuse colour of a dielectric and the specular colour of a metal', () => {
    const red = { width: 1, height: 1, data: Uint8Array.of(255, 0, 0, 64) };
    const dielectric = { r: 0.04, g: 0.04, b: 0.04, a: 1 };
    expect([...specGlossToRoughMetal(red, whitePixel, dielectric, 1).albedo]).toEqual([255, 0, 0, 64]);
    expect([...specGlossToRoughMetal(red, whitePixel, white, 1).albedo]).toEqual([254, 254, 254, 64]);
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
});
