import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { Vector3Axis } from '../../../godot/math/vector3Axis';
import { AlphaAntiAliasing } from '../../../godot/rendering/materials/alphaAntialiasing';
import { AlphaCutMode } from '../../../godot/rendering/materials/alphaCut';
import { TextureFilter } from '../../../godot/rendering/materials/textureFilter';
import { parseAnimatedSprite3D } from './parser';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import { parseSprite3D } from '../sprite3d/parser';
import type { SpriteBase3DProperties } from '../sprites/shared/types';

function parse(properties: Record<string, string>) {
  return parseAnimatedSprite3D(heading('AnimatedSprite3D', { name: 'Coin' }), properties);
}

describe('parseAnimatedSprite3D', () => {
  const materialProperties = [
    ['flip_h', 'true', true],
    ['flip_v', 'true', true],
    ['modulate', 'Color(0.2, 0.3, 0.4, 0.5)', { r: 0.2, g: 0.3, b: 0.4, a: 0.5 }],
    ['transparent', 'false', false],
    ['shaded', 'true', true],
    ['double_sided', 'false', false],
    ['no_depth_test', 'true', true],
    ['fixed_size', 'true', true],
    ['alpha_cut', '1', AlphaCutMode.DISCARD],
    ['alpha_scissor_threshold', '0.25', 0.25],
    ['alpha_hash_scale', '0.5', 0.5],
    ['alpha_antialiasing_mode', '1', AlphaAntiAliasing.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE],
    ['alpha_antialiasing_edge', '0.2', 0.2],
    ['texture_filter', '0', TextureFilter.NEAREST],
    ['render_priority', '7', 7],
  ] as const satisfies readonly (readonly [keyof SpriteBase3DProperties, string, unknown])[];

  it.each(materialProperties)('uses the Sprite3D default for %s', (key) => {
    const sprite = parseSprite3D(heading('Sprite3D', { name: 'Coin' }), {});
    expect(parse({})).toHaveProperty(key, sprite[key]);
  });

  it.each(materialProperties)('reads the authored %s', (key, literal, value) => {
    expect(parse({ [key]: literal })).toHaveProperty(key, value);
  });

  it('reads what places the quad', () => {
    const parsed = parse({
      pixel_size: '0.05',
      axis: '1',
      billboard: '1',
      centered: 'false',
      offset: 'Vector2(2, 3)',
    });
    expect(parsed).toMatchObject({
      pixel_size: 0.05,
      axis: Vector3Axis.Y,
      billboard: BillboardMode.BILLBOARD_ENABLED,
      centered: false,
      offset: { x: 2, y: 3 },
    });
  });

  it('takes Godot’s defaults for absent properties', () => {
    expect(parse({})).toMatchObject({ pixel_size: 0.01, axis: Vector3Axis.Z, centered: true });
  });

  it('keeps an out-of-range axis at its default', () => {
    expect(parse({ axis: '7' }).axis).toBe(Vector3Axis.Z);
  });
});
