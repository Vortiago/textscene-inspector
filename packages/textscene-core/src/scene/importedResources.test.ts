import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import { openScene, type Scene } from './openScene';
import { animatedGlb } from '../resources/formats/glb/testing/animatedGlb';
import { skinnedRigGlb } from '../resources/formats/glb/testing/skinnedRigGlb';

/** An instanced glTF with the skinned mesh Body and an animation. */
async function animatedRigScene(): Promise<Scene> {
  const model = animatedGlb(skinnedRigGlb([0, 0, 0]));
  const scene = openScene({
    source: `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]
`,
    provider: { loadResource: async (path) => (path === 'res://model.glb' ? model : null) },
  });
  await vi.waitFor(() => expect(scene.getNode('Model').getChildren()).toHaveLength(2));
  return scene;
}

// Godot 4.6.3 keeps each of these in the imported scene alone, under a path such as `::ArrayMesh_halq4`.
describe('a resource that a glTF import builds', () => {
  it.each(['mesh', 'skin'])('is a null Object as the %s of a skinned mesh', async (property) => {
    const body = (await animatedRigScene()).getNode('Model/Armature/Skeleton3D/Body');
    expect(await body.get(property)).toEqual({ type: 'Object', text: 'null' });
  });

  it('is in no library list of the AnimationPlayer', async () => {
    const player = (await animatedRigScene()).getNode('Model/AnimationPlayer');
    expect(await player.call('get_animation_library_list')).toMatchObject({ text: 'Array[StringName]([])' });
  });
});
