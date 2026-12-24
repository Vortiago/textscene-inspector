import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import { openScene, type Scene } from './openScene';
import { skinnedRigGlb } from '../resources/formats/glb/testing/skinnedRigGlb';

/** An instanced glTF with the skinned mesh Body. */
async function rigScene(): Promise<Scene> {
  const model = skinnedRigGlb([0, 0, 0]);
  const scene = openScene({
    source: `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]
`,
    provider: { loadResource: async (path) => (path === 'res://model.glb' ? model : null) },
  });
  await vi.waitFor(() => expect(scene.getNode('Model').getChildren()).toHaveLength(1));
  return scene;
}

// Each import ends their paths at random, as in `::ArrayMesh_halq4`, so no file tells them.
describe('a resource that a glTF import builds', () => {
  it.each(['mesh', 'skin'])('is a null Object as the %s of a skinned mesh', async (property) => {
    const body = (await rigScene()).getNode('Model/Armature/Skeleton3D/Body');
    expect(await body.get(property)).toEqual({ type: 'Object', text: 'null' });
  });
});
