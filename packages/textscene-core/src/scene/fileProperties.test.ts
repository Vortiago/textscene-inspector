import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import { openScene } from './openScene';
import { variant } from './variant';

const SUB = `[gd_scene format=3]

[node name="SubRoot" type="Node3D"]
visible = false
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)
`;

const MAIN = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://sub.tscn" id="sub"]

[node name="Main" type="Node3D"]

[node name="Lamp" type="OmniLight3D" parent="."]
omni_range = 3.0
light_energy = 2.0

[node name="Inst" parent="." instance=ExtResource("sub")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 0, 0)
editor_description = "moved"
`;

function openMain() {
  return openScene({
    source: MAIN,
    provider: { loadResource: async (path) => (path === 'res://sub.tscn' ? SUB : null) },
  });
}

describe('fileProperties', () => {
  it('lists the names the file sets on a node, in file order', () => {
    expect(openMain().fileProperties('Lamp')).toEqual(['omni_range', 'light_energy']);
  });

  it('lists none for a node the file sets nothing on', () => {
    expect(openMain().fileProperties('.')).toEqual([]);
  });

  it('lists the names the sub-scene sets, then the names the instancing file adds', async () => {
    const scene = openMain();
    await vi.waitFor(() => expect(scene.fileProperties('Inst')).toContain('visible'));

    expect(scene.fileProperties('Inst')).toEqual(['visible', 'transform', 'editor_description']);
  });

  // mesh_instance_3d.cpp:105-109
  describe('of a MeshInstance3D without a mesh', () => {
    const openMesh = (mesh: string | null) =>
      openScene({
        source: `[gd_scene format=3]

[sub_resource type="BoxMesh" id="Box"]

[node name="Box" type="MeshInstance3D"]${mesh === null ? '' : `\nmesh = ${mesh}`}
surface_material_override/0 = null
visible = false
`,
        provider: { loadResource: async () => null },
      });

    it('leaves out each surface override once a write clears the mesh', async () => {
      const scene = openMesh('SubResource("Box")');
      expect(scene.fileProperties('.')).toEqual(['mesh', 'surface_material_override/0', 'visible']);
      await scene.getNode('.').set('mesh', variant('null'));
      expect(scene.fileProperties('.')).toEqual(['mesh', 'visible']);
    });

    it('leaves them out where the file clears it, until a write sets one', async () => {
      const scene = openMesh('null');
      expect(scene.fileProperties('.')).toEqual(['mesh', 'visible']);
      await scene.getNode('.').set('mesh', variant('SubResource("Box")'));
      expect(scene.fileProperties('.')).toContain('surface_material_override/0');
    });

    it('leaves them out where no file names a mesh', () => {
      expect(openMesh(null).fileProperties('.')).toEqual(['visible']);
    });
  });

  it('throws as getNode does for a path that names no node', () => {
    expect(() => openMain().fileProperties('Gone')).toThrow(/Node not found/);
  });
});
