import { expect, it } from 'vitest';
import { Vector3Axis } from '../../../../godot/math/vector3Axis';
import { AlphaAntiAliasing } from '../../../../godot/rendering/materials/alphaAntialiasing';
import { AlphaCutMode } from '../../../../godot/rendering/materials/alphaCut';
import { BillboardMode } from '../../../../godot/rendering/materials/billboardMode';
import { TextureFilter } from '../../../../godot/rendering/materials/textureFilter';
import { parseSpriteBase3D } from './baseParser';

it('uses the SpriteBase3D defaults for absent properties', () => {
  expect(parseSpriteBase3D({}, 'Sprite3D')).toEqual({
    billboard: BillboardMode.BILLBOARD_DISABLED,
    axis: Vector3Axis.Z,
    pixel_size: 0.01,
    offset: { x: 0, y: 0 },
    centered: true,
    flip_h: false,
    flip_v: false,
    transparent: true,
    modulate: { r: 1, g: 1, b: 1, a: 1 },
    alpha_cut: AlphaCutMode.DISABLED,
    alpha_scissor_threshold: 0.5,
    alpha_hash_scale: 1,
    alpha_antialiasing_mode: AlphaAntiAliasing.ALPHA_ANTIALIASING_OFF,
    alpha_antialiasing_edge: 0,
    texture_filter: TextureFilter.LINEAR_WITH_MIPMAPS,
    no_depth_test: false,
    double_sided: true,
    fixed_size: false,
    shaded: false,
    render_priority: 0,
  });
});
