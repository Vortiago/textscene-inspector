import { expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import { WorldTransforms } from '../../../r3f/sceneCull/worldTransforms.js';
import { cameraCull } from '../../../r3f/testing/cameraCull.js';
import { mountScene } from '../../../r3f/testing/framedTarget.js';
import { drawnMeshes, instanceAs } from '../testing/reactThreeTestInstance.js';
import { untilTranslated } from '../testing/translatedMaterial.js';
import '../../../r3f/nodes/index.js';

it('keeps a loaded empty frame on the live node as its depth changes', async () => {
  const renderer = await mountScene(`[gd_scene format=3]

[sub_resource type="Gradient" id="Ramp"]

[sub_resource type="GradientTexture2D" id="Texture"]
gradient = SubResource("Ramp")
width = 16
height = 16

[sub_resource type="BoxMesh" id="Box"]

[node name="Main" type="Node3D"]

[node name="Sprite" type="Sprite3D" parent="."]
transform = Transform3D(0, 0, 1, 0, 1, 0, -1, 0, 0, 0, 0, 0)
texture = SubResource("Texture")
region_enabled = true
region_rect = Rect2(0, 0, 0, 8)
billboard = 1
fixed_size = true
custom_aabb = AABB(0, 0, 1, 1, 1, 1)
visibility_range_begin = 10.5

[node name="Detail" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
visibility_parent = NodePath("../Sprite")
`);
  onTestFinished(() => renderer.unmount());
  const scene = instanceAs<THREE.Scene>(renderer.scene);
  const node = scene.getObjectByName('Sprite')!;
  const [detail] = drawnMeshes(renderer.scene);
  expect(detail?.name).toBe('Detail');
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
  camera.position.z = 11;
  const visible = cameraCull(scene, camera);
  const transforms = new WorldTransforms(scene);
  transforms.update();
  const right = new THREE.Vector3();
  await renderer.advanceFrames(2, 16);
  transforms.update();
  expect(right.setFromMatrixColumn(node.matrixWorld, 0).z).toBeCloseTo(-1);
  expect(visible(detail!)).toBe(false);
  node.position.set(0, 0, 2);
  await renderer.advanceFrames(2, 16);
  transforms.update();
  expect(right.setFromMatrixColumn(node.matrixWorld, 0).z).toBeCloseTo(-1);
  expect(new THREE.Vector3().setFromMatrixPosition(node.matrixWorld).toArray()).toEqual([0, 0, 2]);
  expect(visible(detail!)).toBe(true);
  expect(transforms.update()).toBe(0);
});

async function spriteWithPasses(flags: string, type = 'Sprite3D') {
  const renderer = await mountScene(`[gd_scene format=3]

[sub_resource type="Gradient" id="Ramp"]

[sub_resource type="GradientTexture2D" id="Texture"]
gradient = SubResource("Ramp")
width = 16
height = 16

[sub_resource type="SpriteFrames" id="Frames"]
animations = [{"frames": [{"duration": 1.0, "texture": SubResource("Texture")}], "loop": true, "name": &"default", "speed": 5.0}]

[sub_resource type="StandardMaterial3D" id="Last"]
albedo_color = Color(0, 1, 0, 1)

[sub_resource type="StandardMaterial3D" id="Overlay"]
albedo_color = Color(1, 0, 0, 1)
next_pass = SubResource("Last")

[node name="Sprite" type="${type}"]
transform = Transform3D(0, 0, 1, 0, 1, 0, -1, 0, 0, 3, 2, 0)
${type === 'Sprite3D' ? 'texture = SubResource("Texture")' : 'sprite_frames = SubResource("Frames")'}
material_overlay = SubResource("Overlay")
${flags}
`);
  onTestFinished(() => renderer.unmount());
  const scene = instanceAs<THREE.Scene>(renderer.scene);
  const draws = await Promise.all(drawnMeshes(renderer.scene).map(untilTranslated));
  expect(draws).toHaveLength(3);
  const transforms = new WorldTransforms(scene);
  transforms.update();
  return { renderer, draws, scene, transforms };
}

it.each(['billboard = 1', 'billboard = 2', 'fixed_size = true'])(
  'keeps the sprite, overlay and next pass idle with %s',
  async (flags) => {
    const { renderer, draws, transforms } = await spriteWithPasses(flags);
    await renderer.advanceFrames(2, 16);
    expect(transforms.update()).toBe(0);
    for (const draw of draws) {
      const right = new THREE.Vector3().setFromMatrixColumn(draw.matrixWorld, 0);
      expect(right.z).toBeCloseTo(-1);
    }
  }
);

it('moves every pass with the parent and settles on the new transform', async () => {
  const { draws, scene, transforms } = await spriteWithPasses('billboard = 1\nfixed_size = true');
  scene.position.x = 5;
  transforms.update();
  for (const draw of draws) {
    expect(new THREE.Vector3().setFromMatrixPosition(draw.matrixWorld).toArray()).toEqual([8, 2, 0]);
  }
  expect(transforms.update()).toBe(0);
});

it.each(['Sprite3D', 'AnimatedSprite3D'])(
  'follows %s as the mixer moves it into view and back',
  async (type) => {
    const { scene, draws } = await spriteWithPasses('billboard = 1\nfixed_size = true', type);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 5;
    const visible = cameraCull(scene, camera);
    const mixer = new THREE.AnimationMixer(scene);
    const track = new THREE.VectorKeyframeTrack('Sprite.position', [0, 1], [3, 2, 0, 0, 0, 0]);
    const action = mixer.clipAction(new THREE.AnimationClip('Move', 1, [track]));
    expect(draws.some(visible)).toBe(false);
    action.play();
    mixer.update(0.9);
    expect(draws.every(visible)).toBe(true);
    action.stop();
    expect(draws.some(visible)).toBe(false);
  }
);
