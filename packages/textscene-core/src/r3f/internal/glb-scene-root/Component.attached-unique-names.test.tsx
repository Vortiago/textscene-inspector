/**
 * A typed node an instancing scene attaches into a GLB belongs to the instancing scene's file, so
 * a `%Name` in its `visibility_parent` reads that file's table (`node.cpp:1930-1938`). Driven by
 * one scene render from 11 units.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';
import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { settleLoads } from '../../testing/settleLoads';
import { DispatchedScene } from '../../testing/DispatchedScene';
import { manualCameraAt, renderScene } from '../../testing/renderScene';
import { drawsColour } from '../../testing/threePasses';

import '../../nodes/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';
import '../../../nodes/3d/meshinstance3d/index';

const GLB_PATH = 'res://rig.glb';

/** Proxy is a DEPENDENCIES range the camera is inside, and `Detail` names it as its visibility parent. */
const HOST = `[gd_scene format=3]

[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]

[sub_resource type="BoxMesh" id="Box"]

[node name="Root" type="Node3D"]

[node name="Proxy" type="MeshInstance3D" parent="."]
unique_name_in_owner = true
mesh = SubResource("Box")
visibility_range_begin = 5.0
visibility_range_fade_mode = 2
`;

const ATTACHED =
  HOST +
  `
[node name="Rig" parent="." instance=ExtResource("1")]

[node name="Detail" type="MeshInstance3D" parent="Rig/Group"]
mesh = SubResource("Box")
visibility_parent = NodePath("%Proxy")
`;

async function renderHost(source: string) {
  const scene = new TscnParser().parse(source);
  const fake = createFakeResourceLoader();
  const glb = new THREE.Group();
  glb.add(Object.assign(new THREE.Group(), { name: 'Group' }));
  seedGlbInstance(fake, GLB_PATH, glb);
  const camera = manualCameraAt({ x: 0.5, y: 0.5, z: 11 });
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene sceneGraph={createSceneGraphFromTscnScene(scene)} loader={fake.loader} />,
    { camera }
  );
  await settleLoads();
  await renderScene(renderer, camera);
  return renderer.scene;
}

describe('a typed node attached into a GLB', () => {
  it('hides while the proxy its %Name visibility_parent names draws inside its range', async () => {
    const scene = await renderHost(ATTACHED);
    const meshes = scene.findAllByType('Mesh').map((mesh) => mesh.instance as THREE.Mesh);
    const detail = meshes.find((mesh) => mesh.parent?.parent?.parent?.name === 'Group')!;
    expect(drawsColour(detail)).toBe(false);
  });
});

describe('a typed child directly under a GLB instance', () => {
  it('keeps the heading scope when the instance overrides its enclosing visibility parent', async () => {
    const scene = await renderHost(
      HOST +
        `
[node name="Far" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
visibility_range_begin = 20.0
visibility_range_fade_mode = 2

[node name="Holder" type="Node3D" parent="."]
visibility_parent = NodePath("../Proxy")

[node name="Rig" parent="Holder" instance=ExtResource("1")]
visibility_parent = NodePath("../../Far")

[node name="Detail" type="MeshInstance3D" parent="Holder/Rig"]
mesh = SubResource("Box")
`
    );
    expect(drawsColour(scene.instance.getObjectByName('Detail') as THREE.Mesh)).toBe(true);
  });
});
