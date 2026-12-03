import { describe, expect, it } from 'vitest';
import { nodeReference } from '../../reading/scopedReference';
import { sceneTables } from '../../reading/reading.testkit';
import { decodeFogMaterial } from './decode';
import { fogMaterialText } from './text';

describe('fogMaterialText', () => {
  it("gives each property as the value its setter sends to Godot's generated shader", () => {
    const text = fogMaterialText(decodeFogMaterial({ density: '-2.0', edge_fade: '-1.0' }), null);
    expect(text.parameters).toEqual({
      density: '-2.0',
      albedo: 'Color(1, 1, 1, 1)',
      emission: 'Color(0, 0, 0, 1)',
      height_falloff: '0.0',
      edge_fade: '0.0',
    });
  });

  it('binds the density texture to the shader uniform that samples it', () => {
    const reference = nodeReference('ExtResource("9_d")', sceneTables(''));
    expect(fogMaterialText(decodeFogMaterial({}), reference).textures).toEqual({
      density_texture: reference,
    });
  });

  it('binds no texture for a FogMaterial without one', () => {
    expect(fogMaterialText(decodeFogMaterial({}), null).textures).toEqual({});
  });
});
