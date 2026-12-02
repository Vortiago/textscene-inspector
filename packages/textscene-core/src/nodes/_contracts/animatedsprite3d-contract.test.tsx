import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFixture } from '../../linter/testing/fixtureCheck';
import { TscnParser } from '../../parser/TscnParser';
import { NodeDispatcher } from '../../r3f/NodeDispatcher';
import { SceneStack } from '../../r3f/testing/SceneStack';
import { manualCameraAt, renderScene } from '../../r3f/testing/renderScene';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { drawnMeshes } from '../3d/testing/reactThreeTestInstance';
import '../../r3f/nodes/index';

const FRAMES_FIXTURE = 'unit-animated-sprite-3d-frames.tscn';

describe('AnimatedSprite3D scene contract', () => {
  it('draws the first, second and clamped frames from two shared texture sources', async () => {
    const source = readFixture(FRAMES_FIXTURE);
    const scene = new TscnParser().parse(source);
    const fake = createFakeResourceLoader();
    const first = new THREE.Texture({ width: 108, height: 135 });
    const second = new THREE.Texture({ width: 107, height: 127 });
    fake.textures.seed('res://textures/dodge-walk1.png', first);
    fake.textures.seed('res://textures/dodge-walk2.png', second);

    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack scene={scene} loader={fake.loader} showGizmos={false}>
        <NodeDispatcher nodes={scene.nodes} />
      </SceneStack>
    );
    await renderScene(renderer, manualCameraAt({ x: 0, y: 1, z: 5 }));

    const meshes = drawnMeshes(renderer.scene);
    expect(meshes.map((mesh) => mesh.name)).toEqual(['First', 'Second', 'Clamped']);
    const [firstView, secondView, clampedView] = meshes.map(
      (mesh) => (mesh.material as THREE.MeshBasicMaterial).map
    );
    expect(firstView?.source).toBe(first.source);
    expect(secondView?.source).toBe(second.source);
    expect(clampedView?.source).toBe(second.source);
    await renderer.unmount();
  });

  it('passes the modulate of an undrawn AnimatedSprite3D down to its child Sprite3D', async () => {
    const source = `[gd_scene format=3]
[ext_resource type="Texture2D" path="res://coin.png" id="coin"]

[node name="Parent" type="AnimatedSprite3D"]
modulate = Color(0.5, 1, 1, 0.5)

[node name="Child" type="Sprite3D" parent="."]
texture = ExtResource("coin")
modulate = Color(0.5, 1, 1, 0.5)`;
    const scene = new TscnParser().parse(source);
    const fake = createFakeResourceLoader();
    fake.textures.seed('res://coin.png', new THREE.Texture({ width: 32, height: 16 }));
    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack scene={scene} loader={fake.loader} showGizmos={false}>
        <NodeDispatcher nodes={scene.nodes} />
      </SceneStack>
    );
    await renderScene(renderer, manualCameraAt({ x: 0, y: 0, z: 5 }));

    const [child] = drawnMeshes(renderer.scene);
    const material = child!.material as THREE.MeshBasicMaterial;
    expect(material.color.getHexString()).toBe('40ffff');
    expect(material.opacity).toBe(0.25);
    await renderer.unmount();
  });
});
