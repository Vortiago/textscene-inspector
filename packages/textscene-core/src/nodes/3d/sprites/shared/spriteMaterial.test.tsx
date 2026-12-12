import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseSpriteBase3D } from './baseParser';
import { useSpriteMaterial } from './spriteMaterial';
import type { SpriteBase3DProperties } from './types';

const SPRITE = parseSpriteBase3D({}, 'Sprite3D');

function materialAcross(first: SpriteBase3DProperties, next: SpriteBase3DProperties) {
  const { result, rerender } = renderHook(({ properties }) => useSpriteMaterial(properties, false), {
    initialProps: { properties: first },
  });
  const before = result.current;
  rerender({ properties: next });
  return { before, after: result.current };
}

describe('useSpriteMaterial', () => {
  it('keeps the material across an edit that sets no material flag, as Godot keeps get_material()', () => {
    const { before, after } = materialAcross(SPRITE, { ...SPRITE, pixel_size: 0.5, flip_h: true });

    expect(after).toBe(before);
  });

  it('builds the material again for a flag get_material_for_2d reads', () => {
    const { before, after } = materialAcross(SPRITE, { ...SPRITE, shaded: !SPRITE.shaded });

    expect(after).not.toBe(before);
    expect(after.properties).not.toEqual(before.properties);
  });

  it('names no texture: the drawn texture is a parameter of the material (edge case)', () => {
    const { after } = materialAcross(SPRITE, SPRITE);

    expect(after.resources).toEqual({});
  });
});
