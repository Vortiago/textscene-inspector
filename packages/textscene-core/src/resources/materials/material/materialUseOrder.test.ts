import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../parser/TscnParser';
import { materialShaderKey, materialUseOrder } from './materialUseOrder';

const GROUND = `[node name="Ground" type="MeshInstance3D" parent="."]
mesh = SubResource("PlaneMesh_ground")
`;

const BOX = `[node name="Box" type="MeshInstance3D" parent="."]
mesh = SubResource("BoxMesh_box")
`;

/** A StandardMaterial3D that is unshaded (`U_`) or lit (`L_`), with the lines of `extra`. */
function material(id: string, extra = ''): string {
  const shading = id.startsWith('U_') ? 'shading_mode = 0\n' : '';
  return `[sub_resource type="StandardMaterial3D" id="${id}"]\n${shading}${extra}\n`;
}

const asBoxMesh = (materialLine: string) =>
  `[sub_resource type="BoxMesh" id="BoxMesh_box"]\n${materialLine}\n`;

const GROUND_MESH = (id: string) =>
  `[sub_resource type="PlaneMesh" id="PlaneMesh_ground"]\nmaterial = SubResource("${id}")\n`;

/** The ranks of each material of the scene text, by sub-resource id. */
function ranksOf(text: string): Record<string, { shaderRank: number; materialRank: number }> {
  const scene = new TscnParser().parse(`[gd_scene format=3]\n\n${text}`);
  const ranks = materialUseOrder(scene);
  return Object.fromEntries([...ranks].map(([key, value]) => [key.replace(/^::/, ''), value]));
}

const root = '[node name="Root" type="Node3D"]\n';

describe('materialUseOrder', () => {
  it('draws the base over its link when both share a key, since the link takes the lower material rank (row 10)', () => {
    const ranks = ranksOf(
      [
        material('L_ground'),
        GROUND_MESH('L_ground'),
        material('U_link'),
        material('U_base', 'next_pass = SubResource("U_link")'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        GROUND,
        BOX,
      ].join('\n')
    );

    expect(ranks['U_link']).toEqual({ shaderRank: 2, materialRank: 2 });
    expect(ranks['U_base']).toEqual({ shaderRank: 2, materialRank: 3 });
  });

  it('draws a link of another key over the base when the ground built the base key first (row 9)', () => {
    const ranks = ranksOf(
      [
        material('L_ground'),
        GROUND_MESH('L_ground'),
        material('U_link'),
        material('L_base', 'next_pass = SubResource("U_link")'),
        asBoxMesh('material = SubResource("L_base")'),
        root,
        GROUND,
        BOX,
      ].join('\n')
    );

    expect(ranks['L_base']!.shaderRank).toBe(1);
    expect(ranks['U_link']!.shaderRank).toBe(2);
  });

  it('draws the base over a lit link when the ground built the link key first (B1)', () => {
    const ranks = ranksOf(
      [
        material('L_ground'),
        GROUND_MESH('L_ground'),
        material('L_link'),
        material('U_base', 'next_pass = SubResource("L_link")'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        GROUND,
        BOX,
      ].join('\n')
    );

    expect(ranks['L_link']!.shaderRank).toBe(1);
    expect(ranks['U_base']!.shaderRank).toBe(2);
  });

  it('draws a lit link over the base when the ground is unshaded (B2)', () => {
    const ranks = ranksOf(
      [
        material('U_ground'),
        GROUND_MESH('U_ground'),
        material('L_link'),
        material('U_base', 'next_pass = SubResource("L_link")'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        GROUND,
        BOX,
      ].join('\n')
    );

    expect(ranks['U_base']!.shaderRank).toBe(1);
    expect(ranks['L_link']!.shaderRank).toBe(2);
  });

  it('builds the key of the first node that uses it, not of the first block (B3)', () => {
    const ranks = ranksOf(
      [
        material('L_ground'),
        GROUND_MESH('L_ground'),
        material('L_link'),
        material('U_base', 'next_pass = SubResource("L_link")'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        BOX,
        GROUND,
      ].join('\n')
    );

    expect(ranks['U_base']!.shaderRank).toBe(1);
    expect(ranks['L_link']!.shaderRank).toBe(2);
  });

  it('draws an overlay over the base when the base property comes first in the node (B4)', () => {
    const ranks = ranksOf(
      [
        material('U_base'),
        material('U_overlay'),
        asBoxMesh(''),
        root,
        '[node name="Box" type="MeshInstance3D" parent="."]',
        'mesh = SubResource("BoxMesh_box")',
        'surface_material_override/0 = SubResource("U_base")',
        'material_overlay = SubResource("U_overlay")',
      ].join('\n')
    );

    expect(ranks['U_base']!.materialRank).toBeLessThan(ranks['U_overlay']!.materialRank);
  });

  it('draws the base over an overlay when the overlay property comes first (B5)', () => {
    const ranks = ranksOf(
      [
        material('U_base'),
        material('U_overlay'),
        asBoxMesh(''),
        root,
        '[node name="Box" type="MeshInstance3D" parent="."]',
        'mesh = SubResource("BoxMesh_box")',
        'material_overlay = SubResource("U_overlay")',
        'surface_material_override/0 = SubResource("U_base")',
      ].join('\n')
    );

    expect(ranks['U_overlay']!.materialRank).toBeLessThan(ranks['U_base']!.materialRank);
  });

  it('uses the material of a mesh at the line of the mesh (B6)', () => {
    const ranks = ranksOf(
      [
        material('U_base'),
        material('U_overlay'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        '[node name="Box" type="MeshInstance3D" parent="."]',
        'material_overlay = SubResource("U_overlay")',
        'mesh = SubResource("BoxMesh_box")',
      ].join('\n')
    );

    expect(ranks['U_overlay']!.materialRank).toBeLessThan(ranks['U_base']!.materialRank);
  });

  it('gives the deepest link of one key the lowest material rank (B7)', () => {
    const ranks = ranksOf(
      [
        material('L_ground'),
        GROUND_MESH('L_ground'),
        material('U_blue'),
        material('U_green', 'next_pass = SubResource("U_blue")'),
        material('U_red', 'next_pass = SubResource("U_green")'),
        asBoxMesh('material = SubResource("U_red")'),
        root,
        GROUND,
        BOX,
      ].join('\n')
    );

    expect(ranks['U_blue']).toEqual({ shaderRank: 2, materialRank: 2 });
    expect(ranks['U_green']).toEqual({ shaderRank: 2, materialRank: 3 });
    expect(ranks['U_red']).toEqual({ shaderRank: 2, materialRank: 4 });
  });

  it('keeps the rank of a material that two nodes use', () => {
    const ranks = ranksOf(
      [
        material('U_one'),
        material('U_two'),
        asBoxMesh('material = SubResource("U_one")'),
        root,
        BOX,
        '[node name="Other" type="MeshInstance3D" parent="."]',
        'surface_material_override/0 = SubResource("U_two")',
        '[node name="Again" type="MeshInstance3D" parent="."]',
        'surface_material_override/0 = SubResource("U_one")',
      ].join('\n')
    );

    expect(ranks['U_one']!.materialRank).toBe(1);
    expect(ranks['U_two']!.materialRank).toBe(2);
  });

  it('stops at a next_pass cycle a hand-written file holds', () => {
    const ranks = ranksOf(
      [
        material('U_a', 'next_pass = SubResource("U_b")'),
        material('U_b', 'next_pass = SubResource("U_a")'),
        asBoxMesh('material = SubResource("U_a")'),
        root,
        BOX,
      ].join('\n')
    );

    expect(Object.keys(ranks).sort()).toEqual(['U_a', 'U_b']);
  });

  it('builds the shader of a ShaderMaterial when the material loads, before every node', () => {
    const ranks = ranksOf(
      [
        '[sub_resource type="Shader" id="Shader_1"]\ncode = "shader_type spatial;"\n',
        '[sub_resource type="ShaderMaterial" id="ShaderMaterial_1"]\nshader = SubResource("Shader_1")\n',
        material('U_base', 'next_pass = SubResource("ShaderMaterial_1")'),
        asBoxMesh('material = SubResource("U_base")'),
        root,
        BOX,
      ].join('\n')
    );

    expect(ranks['ShaderMaterial_1']).toEqual({ shaderRank: 1, materialRank: 1 });
    expect(ranks['U_base']).toEqual({ shaderRank: 2, materialRank: 2 });
  });

  it('gives a material no rank when no node uses it', () => {
    const ranks = ranksOf([material('U_unused'), root].join('\n'));

    expect(ranks).toEqual({});
  });
});

describe('materialShaderKey', () => {
  const keyOf = (properties: Record<string, string>, type = 'StandardMaterial3D') =>
    materialShaderKey(type, properties);

  it('is one key for two materials that differ only in albedo_color', () => {
    expect(keyOf({ albedo_color: 'Color(1, 0, 0, 1)' })).toBe(keyOf({ albedo_color: 'Color(0, 0, 1, 1)' }));
  });

  it('is one key for a value written and the default it equals', () => {
    expect(keyOf({ shading_mode: '1', cull_mode: '0' })).toBe(keyOf({}));
  });

  it.each([
    ['shading_mode', '0'],
    ['cull_mode', '2'],
    ['transparency', '1'],
    ['emission_enabled', 'true'],
    ['no_depth_test', 'true'],
    ['grow', 'true'],
  ])('is another key when %s is %s', (property, value) => {
    expect(keyOf({ [property]: value })).not.toBe(keyOf({}));
  });

  it('is another key for an ORMMaterial3D', () => {
    expect(keyOf({}, 'ORMMaterial3D')).not.toBe(keyOf({}));
  });
});
