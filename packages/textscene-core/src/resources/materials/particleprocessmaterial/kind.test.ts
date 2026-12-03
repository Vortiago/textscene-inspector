import { describe, expect, it } from 'vitest';
import { loadedValue } from '../../reading/reading.testkit';
import { PARTICLE_PROCESS_MATERIAL } from './kind';

const CURVE = '[sub_resource type="Curve" id="curve"]\n_data = []';
const ORBIT = '[sub_resource type="CurveXYZTexture" id="orbit"]\ncurve_x = SubResource("curve")';
const SCALE = '[sub_resource type="CurveTexture" id="scale"]\ncurve = SubResource("curve")';

const materialOf = (body: string, tables = `${CURVE}\n\n${ORBIT}\n\n${SCALE}`) =>
  loadedValue(
    PARTICLE_PROCESS_MATERIAL,
    'SubResource("material")',
    `${tables}\n\n[sub_resource type="ParticleProcessMaterial" id="material"]\n${body}\n`
  );

describe('PARTICLE_PROCESS_MATERIAL', () => {
  it('keeps every property that is no texture in the text the file writes', () => {
    const { source } = materialOf('spread = 12.5\ngravity = Vector3(0, -2, 0)');

    expect(source.properties).toEqual({ spread: '12.5', gravity: 'Vector3(0, -2, 0)' });
  });

  it("names each texture property's class, which picks Godot's text", () => {
    const { source } = materialOf(
      'orbit_velocity_curve = SubResource("orbit")\nscale_curve = SubResource("scale")'
    );

    expect(source.textureClasses).toEqual({
      orbit_velocity_curve: 'CurveXYZTexture',
      scale_curve: 'CurveTexture',
    });
  });

  it('binds each texture to the sampler its setter writes', () => {
    const { textures } = materialOf('scale_curve = SubResource("scale")\nangle_curve = SubResource("scale")');

    expect(Object.keys(textures).sort()).toEqual(['angle_texture', 'scale_curve']);
  });

  it('holds no texture for a property that names a missing resource', () => {
    const { source, textures } = materialOf('scale_curve = SubResource("gone")');

    expect([source.textureClasses, textures]).toEqual([{}, {}]);
  });
});
