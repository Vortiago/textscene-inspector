/**
 * The `MATERIAL` kind passes the table test every kind passes (ADR-0071), and declines every
 * Material class the previewer does not build, the same from either arrival (ADR-0041).
 */
import { describe, expect, it } from 'vitest';
import { describeKindFromEveryOrigin } from '../../reading/everyOrigin.testkit';
import { loadedValue, sceneTables } from '../../reading/reading.testkit';
import { nodeReference } from '../../reading';
import { staticSnapshot } from '../../reading/staticSnapshot.testkit';
import { MATERIAL } from './kind';
import type { Material } from './types';

/**
 * The material as plain data. A reference keeps only what it names: its tables differ by origin,
 * and the value they resolve to is read by the texture kind.
 */
function summary(material: Material): unknown {
  if (material.form === 'declined' || material.form === 'spatial-shader') return material;
  if (material.form === 'orm') return { form: 'orm', properties: material.baseMaterial.properties };
  if (material.form === 'sky') {
    const panorama = material.properties.textures.source_panorama;
    return { type: material.type, panorama: panorama && 'ref' in panorama ? panorama.ref : undefined };
  }
  const textures = Object.entries(material.textures).map(([slot, reference]) => [slot, reference.ref]);
  return { albedo: material.data.albedo, textures, nextPass: material.nextPass?.ref };
}

const PAINT =
  'albedo_color = Color(1, 0, 0, 1)\nnormal_enabled = true\nnormal_texture = SubResource("missing")';

describeKindFromEveryOrigin([
  {
    kind: MATERIAL,
    className: 'StandardMaterial3D',
    body: PAINT,
    expected: {
      albedo: [1, 0, 0],
      textures: [['normal_texture', 'SubResource("missing")']],
      nextPass: undefined,
    },
    summarise: summary,
  },
  {
    kind: MATERIAL,
    className: 'ORMMaterial3D',
    body: 'albedo_color = Color(0.1, 0.3, 0.9, 1)',
    expected: { form: 'orm', properties: { albedo_color: 'Color(0.1, 0.3, 0.9, 1)' } },
    summarise: summary,
  },
  {
    kind: MATERIAL,
    className: 'PanoramaSkyMaterial',
    body: 'panorama = ExtResource("1_sky")',
    expected: { type: 'PanoramaSkyMaterial', panorama: 'ExtResource("1_sky")' },
    summarise: summary,
  },
  {
    kind: MATERIAL,
    className: 'ShaderMaterial',
    body: '',
    expected: { form: 'declined', type: 'ShaderMaterial' },
  },
]);

describe('MATERIAL of a StandardMaterial3D', () => {
  const materialAt = (body: string) => {
    const material = loadedValue(
      MATERIAL,
      'SubResource("m")',
      `[sub_resource type="StandardMaterial3D" id="m"]\n${body}\n`
    );
    if (material.form !== 'standard') throw new Error(`expected the standard form, got ${material.form}`);
    return material;
  };

  it("hands on every property for Godot's generated shader, the resources apart", () => {
    const { baseMaterial } = materialAt('roughness = 0.25\nnormal_texture = SubResource("map")');

    expect(baseMaterial.materialClass).toBe('StandardMaterial3D');
    expect(baseMaterial.properties).toEqual({ roughness: '0.25' });
    expect(baseMaterial.resources.normal_texture?.ref).toBe('SubResource("map")');
  });

  it('hands on no slot whose feature gate is off, as Godot samples none', () => {
    expect(materialAt('normal_texture = SubResource("map")').textures).toEqual({});
  });

  it('holds a slot below a material that is not local to scene as shared', () => {
    expect(materialAt('albedo_texture = SubResource("map")').textures.albedo_texture?.isHeldLocally).toBe(
      false
    );
  });

  it('holds a slot below a material that is local to scene as the node holds it', () => {
    const material = materialAt('resource_local_to_scene = true\nalbedo_texture = SubResource("map")');

    expect(material.textures.albedo_texture?.isHeldLocally).toBe(true);
  });
});

describe('MATERIAL of a ShaderMaterial', () => {
  const materialOf = (shaderType: string) =>
    loadedValue(
      MATERIAL,
      'SubResource("m")',
      [
        `[sub_resource type="Shader" id="code"]\ncode = "shader_type ${shaderType};\nuniform float tint;\n"`,
        '[sub_resource type="ShaderMaterial" id="m"]\nshader = SubResource("code")\nshader_parameter/tint = 0.25',
      ].join('\n\n')
    );

  it("hands on a spatial shader's text and the material's parameters", () => {
    expect(materialOf('spatial')).toEqual({
      form: 'spatial-shader',
      renderPriority: 0,
      nextPass: null,
      shader: {
        code: 'shader_type spatial;\nuniform float tint;\n',
        file: 'SubResource("code")',
        parameters: { tint: '0.25' },
        textures: {},
      },
    });
  });

  it("hands on a spatial ShaderMaterial's render_priority", () => {
    const material = loadedValue(
      MATERIAL,
      'SubResource("m")',
      [
        '[sub_resource type="Shader" id="code"]\ncode = "shader_type spatial;\n"',
        '[sub_resource type="ShaderMaterial" id="m"]\nrender_priority = 2\nshader = SubResource("code")',
      ].join('\n\n')
    );

    expect(material).toMatchObject({ form: 'spatial-shader', renderPriority: 2 });
  });

  it('declines a canvas item shader, which no 3D surface draws', () => {
    expect(materialOf('canvas_item')).toEqual({ form: 'declined', type: 'ShaderMaterial' });
  });
});

describe('MATERIAL of a resource that is no Material', () => {
  it('refuses it as the wrong type', () => {
    const scene = sceneTables('[sub_resource type="BoxMesh" id="m"]\n');

    expect(staticSnapshot({}).read(nodeReference('SubResource("m")', scene), MATERIAL)).toMatchObject({
      status: 'unavailable',
      reason: 'wrong-type',
    });
  });
});
