import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL_SHADER } from './defaultMaterial';

/** The hardcoded default material shader (`scene_shader_forward_clustered.cpp:905-925`). */
describe('the default 3D material shader', () => {
  it('writes ALBEDO = vec3(0.6)', () => {
    expect(DEFAULT_MATERIAL_SHADER).toContain('ALBEDO = vec3(0.6);');
  });

  it('writes ROUGHNESS = 0.8 in vertex() and fragment()', () => {
    expect(DEFAULT_MATERIAL_SHADER.match(/ROUGHNESS = 0\.8;/g)).toHaveLength(2);
  });

  it('writes METALLIC = 0.2', () => {
    expect(DEFAULT_MATERIAL_SHADER).toContain('METALLIC = 0.2;');
  });
});
