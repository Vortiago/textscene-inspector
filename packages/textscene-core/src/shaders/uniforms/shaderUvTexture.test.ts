import { DataTexture } from 'three';
import { int, vec2 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { shaderUvTexture } from './shaderUvTexture.js';

const flat = () => new DataTexture(new Uint8Array(4), 1, 1);

describe('shaderUvTexture', () => {
  it('reads a fixed texture at the UV the shader gives, with no matrix three updates each draw', () => {
    expect(shaderUvTexture(flat()).sample(vec2(0.5, 0.5)).updateMatrix).toBe(false);
  });

  it('reads a level three derives at the UV the shader gives', () => {
    expect(shaderUvTexture(flat()).level(int(1)).updateMatrix).toBe(false);
  });

  it('keeps the texture it was given, which it never swaps for a copy', () => {
    const value = flat();

    expect(shaderUvTexture(value).value).toBe(value);
  });
});
