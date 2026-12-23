import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFixture } from '../../linter/testing/fixtureCheck';
import { TscnParser } from '../../parser/TscnParser';
import { NodeDispatcher } from '../../r3f/NodeDispatcher';
import { SceneStack } from '../../r3f/testing/SceneStack';
import { manualCameraAt, renderScene } from '../../r3f/testing/renderScene';
import { drawsColour } from '../../r3f/testing/threePasses';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { drawnMeshes, instanceAs } from '../3d/testing/reactThreeTestInstance';
import '../../r3f/nodes/index';

function quadWidth(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingBox();
  return geometry.boundingBox!.getSize(new THREE.Vector3()).x;
}

const FRAMES_FIXTURE = 'unit-animated-sprite-3d-frames.tscn';

async function mountVisibilityScene(
  animationsProperty: string,
  properties: string,
  fake = createFakeResourceLoader()
) {
  const source = `[gd_scene format=3]
[ext_resource type="Texture2D" path="res://coin.png" id="coin"]
[ext_resource type="Texture2D" path="res://frame.tres" id="saved"]
[sub_resource type="AtlasTexture" id="atlas"]
[sub_resource type="AtlasTexture" id="atlas_with_sheet"]
atlas = ExtResource("coin")
[sub_resource type="ImageTexture" id="image"]
[sub_resource type="SpriteFrames" id="frames"]
${animationsProperty}
[sub_resource type="BoxMesh" id="box"]
[node name="Root" type="Node3D"]
[node name="Sprite" type="AnimatedSprite3D" parent="."]
sprite_frames = SubResource("frames")
${properties}
[node name="Dependant" type="MeshInstance3D" parent="."]
visibility_parent = NodePath("../Sprite")
mesh = SubResource("box")
`;
  const scene = new TscnParser().parse(source);
  return ReactThreeTestRenderer.create(
    <SceneStack scene={scene} loader={fake.loader} showGizmos={false}>
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
}

async function drawDependant(renderer: Awaited<ReturnType<typeof mountVisibilityScene>>): Promise<boolean> {
  await renderScene(renderer, manualCameraAt({ x: 0, y: 0, z: 5 }));
  const dependant = instanceAs<THREE.Mesh>(renderer.scene.findByProps({ name: 'Dependant' }));
  return drawsColour(dependant);
}

async function dependantDraws(
  animationsProperty: string,
  properties: string,
  fake?: ReturnType<typeof createFakeResourceLoader>
): Promise<boolean> {
  const renderer = await mountVisibilityScene(animationsProperty, properties, fake);
  try {
    return await drawDependant(renderer);
  } finally {
    await renderer.unmount();
  }
}

const CUSTOM_AABB = 'custom_aabb = AABB(-1, -1, -1, 2, 2, 2)';
const FAR_RANGE = 'visibility_range_end = 10.0';

function frameWithTexture(texture: string): string {
  return `animations = [{"frames": [{"texture": ${texture}, "duration": 1.0}], "loop": true, "name": &"default", "speed": 5.0}]`;
}

describe('AnimatedSprite3D scene contract', () => {
  it('draws two frames of one animation and one of another from two shared texture sources', async () => {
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
    expect(meshes.map((mesh) => mesh.name)).toEqual(['First', 'Second', 'Idle']);
    expect(meshes.map((mesh) => Math.round(quadWidth(mesh.geometry) * 100))).toEqual([108, 107, 107]);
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
    const colour = child!.geometry.getAttribute('color');
    expect([colour.getX(0), colour.getY(0), colour.getW(0)].map((v) => Math.round(v * 255))).toEqual([
      63, 255, 63,
    ]);
    await renderer.unmount();
  });

  it.each(['ExtResource("coin")', 'ExtResource("saved")', 'SubResource("missing")'])(
    'keeps a visibility dependant drawable when the selected texture %s is unavailable',
    async (reference) => {
      const fake = createFakeResourceLoader();
      fake.textures.seed('res://coin.png', null);
      fake.resources.seed('res://frame.tres', null);
      expect(await dependantDraws(frameWithTexture(reference), `${CUSTOM_AABB}\n${FAR_RANGE}`, fake)).toBe(
        true
      );
    }
  );

  it('updates visibility dependants when a pending frame texture fails and then loads', async () => {
    const fake = createFakeResourceLoader();
    const renderer = await mountVisibilityScene(
      frameWithTexture('ExtResource("coin")'),
      `${CUSTOM_AABB}\n${FAR_RANGE}`,
      fake
    );
    try {
      expect(await drawDependant(renderer)).toBe(false);

      await ReactThreeTestRenderer.act(async () => {
        fake.textures._fail('res://coin.png', 'Texture file unavailable');
      });
      expect(await drawDependant(renderer)).toBe(true);

      await ReactThreeTestRenderer.act(async () => {
        fake.textures._resolve('res://coin.png', new THREE.Texture({ width: 32, height: 16 }));
      });
      expect(await drawDependant(renderer)).toBe(false);
    } finally {
      await renderer.unmount();
    }
  });

  it.each(['atlas', 'atlas_with_sheet', 'image'])(
    'keeps the base of an existing empty %s texture with custom bounds',
    async (id) => {
      const fake = createFakeResourceLoader();
      fake.textures.seed('res://coin.png', null);
      expect(
        await dependantDraws(frameWithTexture(`SubResource("${id}")`), `${CUSTOM_AABB}\n${FAR_RANGE}`, fake)
      ).toBe(false);
    }
  );

  it('drops the geometry base of an empty frame even with custom bounds', async () => {
    expect(await dependantDraws(frameWithTexture('null'), `${CUSTOM_AABB}\n${FAR_RANGE}`)).toBe(true);
  });

  it('keeps the geometry base of an absent animation with custom bounds', async () => {
    expect(
      await dependantDraws(frameWithTexture('null'), `animation = &"missing"\n${CUSTOM_AABB}\n${FAR_RANGE}`)
    ).toBe(false);
  });

  it('drops the base for the empty default animation when the animations property is omitted', async () => {
    expect(await dependantDraws('', `${CUSTOM_AABB}\n${FAR_RANGE}`)).toBe(true);
  });

  it('keeps the base when an explicit empty array clears the default animation', async () => {
    expect(await dependantDraws('animations = []', `${CUSTOM_AABB}\n${FAR_RANGE}`)).toBe(false);
  });
});
