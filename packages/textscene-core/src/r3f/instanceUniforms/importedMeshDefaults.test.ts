import { describe, expect, it, vi } from 'vitest';
import '../sceneLiveTree.js';
import { nodesGlb } from '../../resources/formats/glb/testing/nodesGlb.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';

const PHASE = 'instance_shader_parameters/phase';
const NIL = variant('null');
const paint = (phase: number) => `[sub_resource type="Shader" id="Shader"]
code = "shader_type spatial; instance uniform float phase = ${phase};"

[sub_resource type="ShaderMaterial" id="Paint"]
shader = SubResource("Shader")
`;

const PAINTED = `[gd_resource type="ShaderMaterial" format=3]

[sub_resource type="Shader" id="Shader"]
code = "shader_type spatial; instance uniform float phase = 0.75;"

[resource]
shader = SubResource("Shader")
`;
const REMAPPED = `[remap]

importer="scene"

[params]

_subresources={
"materials": {
"Skin": {
"use_external/enabled": true,
"use_external/path": "res://painted.tres"
}
}
}
`;

const MODEL = nodesGlb(
  [
    { name: 'Body', mesh: 0 },
    { name: 'Pair', mesh: 1 },
  ],
  {
    materials: [{ name: 'Skin' }],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0 }, material: 0 }] },
      { primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 0 } }] },
    ],
  }
);

/** The default of `phase` on the glTF mesh `name`, under a heading of `lines`. */
async function phaseOf(name: string, lines: string, sidecar: string | null = null) {
  const files: Record<string, ArrayBuffer | string | null> = {
    'res://model.glb': MODEL,
    'res://model.glb.import': sidecar,
    'res://painted.tres': PAINTED,
  };
  const scene = openScene({
    source: `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

${paint(0.25)}
[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]

[node name="${name}" parent="Model"]
${lines}
`,
    provider: { loadResource: async (path) => files[path] ?? null },
  });
  await vi.waitFor(() => expect(scene.getNodeOrNull(`Model/${name}`)?.type).toBe('MeshInstance3D'));
  return scene.getNode(`Model/${name}`).get(PHASE);
}

// Godot 4.6.3 answers each value (measured).
describe('an instance uniform of a mesh of an instanced glTF', () => {
  it.each(['surface_material_override/0', 'material_override', 'material_overlay'])(
    'has the default of the shader that %s sets',
    async (property) => {
      expect(await phaseOf('Body', `${property} = SubResource("Paint")`)).toBe(0.25);
    }
  );

  it('has the default of a shader on the second surface', async () => {
    expect(await phaseOf('Pair', 'surface_material_override/1 = SubResource("Paint")')).toBe(0.25);
  });

  it('has the default of a material that the import takes from a file', async () => {
    expect(await phaseOf('Body', 'visible = true', REMAPPED)).toBe(0.75);
  });

  it('has no default past the surfaces of the mesh, nor once a heading clears it', async () => {
    const PAINT = 'surface_material_override/1 = SubResource("Paint")';
    expect(await phaseOf('Body', PAINT)).toEqual(NIL);
    expect(await phaseOf('Pair', `mesh = null\n${PAINT}`)).toEqual(NIL);
  });
});
