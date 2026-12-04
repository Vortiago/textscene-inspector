import { describe, expect, it } from 'vitest';
import { CURVE_TEXTURE_TEXTURE_MODE_NAMES } from './curveTexture.js';

describe('CURVE_TEXTURE_TEXTURE_MODE_NAMES', () => {
  it('names each mode as Godot spells it', () => {
    expect(CURVE_TEXTURE_TEXTURE_MODE_NAMES).toEqual({ 0: 'TEXTURE_MODE_RGB', 1: 'TEXTURE_MODE_RED' });
  });
});
