/**
 * A typed node added below a Skeleton3D or BoneAttachment3D of an instanced GLB rides with that
 * node: its transform and its visibility reach the node's children.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode } from '../../../parser/types';
import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { degToRad } from '../../../godot/math/math';
import { parseTscnContent } from '../../../scene/parseScene';
import { DispatchedScene } from '../../testing/DispatchedScene';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { fixturesDir, parsedNode, translated } from '../../../parser/testing/parserKit';
import { useSelection, type SelectionContextValue } from '../../contexts/SelectionContext';
import { frameGroupPath } from '../../../resources/formats/glb/godotNodes';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { visibleInTree } from '../../visibleInTree';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { animatedSkeletonGlb, attachedRig, renamedAttachmentGlb, skeletonGlb } from './rigScene.testkit';
import { worldPosition } from './glbGraph.testkit';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { trackTargetFinder } from '../../animation/trackTargets';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { settleLoads } from '../../testing/settleLoads';
import {
  mountWithPlayer,
  objectAt,
  pause,
  pauseAt,
  play,
  sceneRoot,
  select,
  stop,
} from '../../testing/animationPlayback';
import { subtreeObjects } from '../../animation/poseSnapshot';
import { MovedTargets } from '../../animation/clipPlayback/movedTargets';
import { nextWrite } from '../../writeOrder';
import { ModifierPlayback } from '../../../nodes/3d/skeleton3d/skeletonPose';

import '../../nodes/index';
import '../../../nodes/3d/skeleton/copytransformmodifier3d/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';
import '../../../nodes/3d/meshinstance3d/index';

const GLB_PATH = 'res://rig.glb';
const BOX_MESH = { id: 'Box', type: 'BoxMesh', data: {} };

/** A typed MeshInstance3D added below the node at `parentPath` of the GLB. */
const marker = (parentPath: string): TscnNode => ({
  ...parsedNode({ name: 'Marker', type: 'MeshInstance3D' }, { mesh: 'SubResource("Box")' }),
  instanceSubPath: parentPath,
});

/** A type-less override of the Skeleton3D, as `[node name="Skeleton3D" parent="Rig/Armature" index="0"]` writes it. */
const skeletonOverride = (raw: Record<string, string>, transform?: string): TscnNode => ({
  ...parsedNode({ name: 'Skeleton3D', type: 'Node3D' }, { ...raw, ...(transform ? { transform } : {}) }),
  type: '',
  instanceSubPath: 'Armature',
  overridesExistingNode: true,
});

let selection: SelectionContextValue;
function SelectionProbe() {
  selection = useSelection();
  return null;
}

async function renderRig(children: TscnNode[], data = RIG_GLB) {
  const fake = createFakeResourceLoader();
  seedGlbInstance(fake, GLB_PATH, await createGLBMesh(data, NO_SIDECAR));
  const instance: TscnNode = {
    ...parsedNode({ name: 'Rig', type: 'Node', instance: 'ExtResource("rig")' }),
    children,
  };
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: [BOX_MESH],
        externalResources: [{ id: 'rig', path: GLB_PATH, type: 'PackedScene' }],
      }}
    >
      <SelectionProbe />
      <NodeDispatcher nodes={[instance]} />
    </SceneStack>
  );
  await settleLoads();
  renderer.scene.instance.updateMatrixWorld(true);
  return renderer;
}

function markerMesh(renderer: Awaited<ReturnType<typeof renderRig>>): THREE.Object3D {
  const mesh = renderer.scene.instance.getObjectByName('Marker');
  expect(mesh, 'the added node should be mounted').toBeDefined();
  return mesh!;
}

it('highlights both Body rows on the mounted mesh while only the holder moves Cap', async () => {
  const renderer = await renderRig([], skinnedRigGlb([0, 0, 0], { bodyChild: true }));
  const { nodeObjectMap, objectPathMap } = selection;
  const find = trackTargetFinder(nodeObjectMap);
  const holderPath = 'Rig/Armature/Body';
  const meshPath = 'Rig/Armature/Skeleton3D/Body';
  const holder = find(holderPath)!;
  const cap = find(holderPath + '/Cap')!;
  const mesh = find(meshPath)!;
  expect(mesh.type).toBe('SkinnedMesh');
  expect(renderer.scene.instance.getObjectById(mesh.id)).toBe(mesh);
  expect(nodeObjectMap.get(holderPath)).toBe(mesh);
  expect(nodeObjectMap.get(meshPath)).toBe(mesh);
  expect(objectPathMap.get(mesh)).toBe(meshPath);
  expect(cap.parent).toBe(holder);
  holder.position.x = 7;
  renderer.scene.instance.updateMatrixWorld(true);
  expect(cap.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(7);
  expect(mesh.position.x).toBe(0);
  expect(godotMatrixWorld(mesh, new THREE.Matrix4()).elements[12]).toBeCloseTo(0);
  await renderer.unmount();
  expect(nodeObjectMap.has(holderPath)).toBe(false);
  expect(nodeObjectMap.has(meshPath)).toBe(false);
  expect(objectPathMap.has(mesh)).toBe(false);
  expect(find(meshPath)).toBeNull();
});

it('selects the mesh node for a primitive, which no transform track binds to', async () => {
  const renderer = await renderRig([], nodesGlb([{ name: 'Multi', mesh: 1 }]));
  const { nodeObjectMap, objectPathMap } = selection;
  const primitive = renderer.scene.instance.getObjectByName('mesh_1')!;
  expect(primitive.type).toBe('Mesh');
  expect(objectPathMap.get(primitive)).toBeUndefined();
  expect(objectPathMap.get(primitive.parent!)).toBe('Rig/Multi');
  expect(trackTargetFinder(nodeObjectMap)('Rig/Multi/mesh_1')).toBeNull();
  await renderer.unmount();
});

describe('GLBSceneRoot — a node added below a Skeleton3D', () => {
  it('selects an authored Hand, not the joint it shares a name with', async () => {
    const glb = nodesGlb([{ name: 'Hand' }], { skins: [{ joints: [0] }] });
    await renderRig([{ ...marker('Skeleton3D'), name: 'Hand' }], glb);
    expect(
      selection.nodeObjectMap.get('Rig/Skeleton3D/Hand')?.getObjectByProperty('isMesh', true)
    ).toBeDefined();
    const find = trackTargetFinder(selection.nodeObjectMap);
    expect(find('Rig/Skeleton3D/Hand@1')).toBeNull();
    expect(find('Rig/Skeleton3D/Hand')?.name).toBe('Hand');
  });

  it.each([true, false])(
    'keeps an attachment beside a promoted mesh with a child present %s',
    async (hasChild) => {
      const glb = nodesGlb(
        [
          { name: 'Armature', children: [1] },
          { name: 'Hip', children: [2] },
          { name: 'Sword', translation: [1, 0, 0], mesh: 0, children: hasChild ? [3, 4] : [3] },
          { name: 'Tip' },
          ...(hasChild ? [{ name: 'Gem', mesh: 0, translation: [0, 2, 0] }] : []),
        ],
        { skins: [{ joints: [1, 3] }] }
      );
      const path = 'Armature/Skeleton3D/Sword';
      const edit = { ...skeletonOverride({}, translated(5, 0, 0)), name: 'Sword', instanceSubPath: path };
      const renderer = await renderRig([edit, marker(path)], glb);
      const root = renderer.scene.instance;
      expect(worldPosition(root, 'Sword')).toEqual([6, 0, 0]);
      expect(worldPosition(root, 'Marker')).toEqual([1, 0, 0]);
      if (hasChild) expect(worldPosition(root, 'Gem')).toEqual([6, 2, 0]);
    }
  );

  it('carries a node on Hip when the instance poses Hip', async () => {
    const renderer = await renderRig([
      marker('Armature/Skeleton3D/Hip'),
      skeletonOverride({ 'bones/0/position': 'Vector3(0.5, 1, 0)' }),
    ]);

    expect(markerMesh(renderer).getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0.5, 1, 0]);
  });

  it('moves with the transform the instancing scene gives the Skeleton3D', async () => {
    const renderer = await renderRig([
      marker('Armature/Skeleton3D'),
      skeletonOverride({}, translated(0, 2, 0)),
    ]);

    expect(markerMesh(renderer).getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 2, 0]);
  });

  it('is hidden with the Skeleton3D', async () => {
    const renderer = await renderRig([marker('Armature/Skeleton3D'), skeletonOverride({ visible: 'false' })]);

    expect(visibleInTree(markerMesh(renderer))).toBe(false);
  });

  it('hides the skinned mesh the GLB holds beside its bones', async () => {
    const renderer = await renderRig([skeletonOverride({ visible: 'false' })]);

    const skeleton = selection.nodeObjectMap.get('Rig/Armature/Skeleton3D')!;
    expect(frameGroupPath(skeleton)).toBe('Armature/Skeleton3D');
    expect(frameGroupPath(selection.nodeObjectMap.get('Rig/Armature/Skeleton3D/Hip')!)).toBe(
      'Armature/Skeleton3D/Hip'
    );
    expect(visibleInTree(renderer.scene.instance.getObjectByName('Sword')!)).toBe(false);
    expect(visibleInTree(renderer.scene.instance.getObjectByName('Body')!)).toBe(false);
  });

  it('is drawn when a BoneAttachment3D beside it is hidden', async () => {
    const hiddenAttachment: TscnNode = {
      ...skeletonOverride({ visible: 'false' }),
      name: 'Hip',
      instanceSubPath: 'Armature/Skeleton3D',
    };

    const renderer = await renderRig([marker('Armature/Skeleton3D'), hiddenAttachment]);

    expect(visibleInTree(markerMesh(renderer))).toBe(true);
  });
});

describe('GLBSceneRoot — a node added below a BoneAttachment3D', () => {
  const external = 'external_skeleton = NodePath("../../../Rig")\nuse_external_skeleton = true\nbone_idx = 0';
  it.each([
    ['external', external, [6, 0, 0]],
    ['singular parent and external', external, [6, 0, 0], 'Transform3D(0,0,0,0,1,0,0,0,1,3,0,0)'],
    ['internal', 'bone_idx = 1', [0, 0, 0]],
    ['original', '', [1.5, 0.5, 0]],
  ] as const)(
    'mounts a top_level attachment in world space with its %s binding',
    async (_, binding, [x, y, z], model: string = translated(3, 0, 0)) => {
      const fake = createFakeResourceLoader();
      const glb = await createGLBMesh(
        fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-skeleton-bones.glb')),
        AS_BONES
      );
      seedGlbInstance(fake, GLB_PATH, glb);
      const { sceneGraph } = parseTscnContent(
        `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Hip"
bones/0/position = Vector3(6,0,0)
[node name="Model" parent="." instance=ExtResource("1")]
transform = ${model}
[node name="Sword" parent="Model/Skeleton3D"]
top_level = true
${binding}
[node name="Marker" type="Node3D" parent="Model/Skeleton3D/Sword"]`,
        'res://main.tscn'
      );
      const renderer = await ReactThreeTestRenderer.create(
        <DispatchedScene sceneGraph={sceneGraph!} loader={fake.loader} />
      );
      await settleLoads();
      const root = renderer.scene.instance;
      expect(worldPosition(root, 'Hip')).toEqual([3, 0, 0]);
      for (const name of ['Sword', 'Marker']) {
        const object = root.getObjectByName(name)!;
        object.updateWorldMatrix(true, false);
        expect
          .soft(object.matrixWorld.elements)
          .toEqual(new THREE.Matrix4().makeTranslation(x, y, z).elements);
      }
      await renderer.unmount();
    }
  );

  it('mounts a relayed attachment and its children independently of the joint', async () => {
    const fake = createFakeResourceLoader();
    const glb = await createGLBMesh(
      fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-skeleton-bones.glb')),
      AS_BONES
    );
    seedGlbInstance(fake, GLB_PATH, glb);
    const { sceneGraph } = parseTscnContent(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1
[node name="Marker" type="Node3D" parent="Model/Skeleton3D/Sword"]
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = ${translated(9, 0, 0)}
remote_path = NodePath("../Model/Skeleton3D/Sword")`,
      'res://main.tscn'
    );
    const renderer = await ReactThreeTestRenderer.create(
      <DispatchedScene sceneGraph={sceneGraph!} loader={fake.loader} />
    );
    await settleLoads();
    const root = renderer.scene.instance;
    expect(worldPosition(root, 'Hip')).toEqual([0, 0, 0]);
    expect.soft(worldPosition(root, 'Sword')).toEqual([9, 0, 0]);
    expect(worldPosition(root, 'Marker')).toEqual([9, 0, 0]);
    await renderer.unmount();
  });

  it('is hidden with the BoneAttachment3D', async () => {
    const hiddenAttachment: TscnNode = {
      ...skeletonOverride({ visible: 'false' }),
      name: 'Hip',
      instanceSubPath: 'Armature/Skeleton3D',
    };

    const renderer = await renderRig([marker('Armature/Skeleton3D/Hip'), hiddenAttachment]);

    expect(visibleInTree(markerMesh(renderer))).toBe(false);
  });
});

describe('scene riders on a scaled GLB', () => {
  it.each([false, true])(
    'keeps unrigged baked geometry and scene child units with override %s',
    async (edit) => {
      const fake = createFakeResourceLoader();
      const glb = await createGLBMesh(nodesGlb([{ name: 'Box', mesh: 0 }]), NO_SIDECAR);
      applyRootScale(glb, { scale: 2, bake: true });
      seedGlbInstance(fake, GLB_PATH, glb);
      const { sceneGraph } = parseTscnContent(
        `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${edit ? '[node name="Box" parent="Model"]\ntransform = ' + translated(3, 0, 0) : ''}
[node name="Marker" type="Node3D" parent="Model/Box"]
transform = ${translated(1, 0, 0)}`,
        'res://main.tscn'
      );
      const renderer = await ReactThreeTestRenderer.create(
        <DispatchedScene sceneGraph={sceneGraph!} loader={fake.loader} />
      );
      await settleLoads();
      const root = renderer.scene.instance;
      root.updateMatrixWorld(true);
      expect.soft(root.getObjectByName('Box')!.matrixWorld.elements[0]).toBe(2);
      expect(root.getObjectByName('Marker')!.matrixWorld.elements).toEqual(
        new THREE.Matrix4().makeTranslation(edit ? 4 : 1, 0, 0).elements
      );
      await renderer.unmount();
    }
  );
  it.each([
    [false, true, 1, 1, 'none'],
    [false, true, 4, 1, 'armature'],
    [false, true, 4, 1, 'skeleton'],
    [true, true, 1, 1, 'none'],
    [false, false, 2, 2, 'none'],
  ] as const)(
    'mounts in bone space with a root skeleton %s and bake %s at x=%s scale=%s with edit %s',
    async (asBones, bake, x, size, edit) => {
      const fake = createFakeResourceLoader();
      const file = asBones ? 'unit-glb-skeleton-bones.glb' : 'unit-glb-skeleton.glb';
      const glb = await createGLBMesh(
        fileBytes(join(fixturesDir(), 'meshes', file)),
        asBones ? AS_BONES : NO_SIDECAR
      );
      applyRootScale(glb, { scale: 2, bake });
      seedGlbInstance(fake, GLB_PATH, glb);
      const parent = asBones ? 'Model' : 'Model/Armature';
      const index = asBones ? 1 : 0;
      const { sceneGraph } = parseTscnContent(
        `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${edit === 'armature' ? '[node name="Armature" parent="Model"]\ntransform = ' + translated(3, 0, 0) : ''}
[node name="Skeleton3D" parent="${parent}"]
${edit === 'skeleton' ? 'transform = ' + translated(3, 0, 0) : ''}
bones/${index}/position = Vector3(1,0,0)
[node name="Flag" type="BoneAttachment3D" parent="${parent}/Skeleton3D"]
bone_idx = ${index}`,
        'res://main.tscn'
      );
      const renderer = await ReactThreeTestRenderer.create(
        <DispatchedScene sceneGraph={sceneGraph!} loader={fake.loader} />
      );
      await settleLoads();
      const root = renderer.scene.instance;
      root.updateMatrixWorld(true);
      expect(worldPosition(root, 'Hip')).toEqual([x, 0, 0]);
      expect(root.getObjectByName('Flag')!.matrixWorld.elements).toEqual(
        new THREE.Matrix4().makeScale(size, size, size).setPosition(x, 0, 0).elements
      );
      await renderer.unmount();
    }
  );
});

it('moves a child under a renamed imported attachment when playing, seeking and rewinding after a reload', async () => {
  const glb = await renamedAttachmentGlb('Hip');
  const { renderer, fake } = await mountWithPlayer(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="Animation" id="Move"]
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Model/Armature/Skeleton3D/Sword/Rig:Pivot")
tracks/0/keys = PackedFloat32Array(0,1,0,0,0,1,1,8,0,0)
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${attachedRig}
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}`,
    'Root/Player',
    { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
  );
  await settleLoads();
  const advance = (delta = 0) => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, delta));
  const marker = () => {
    const root = sceneRoot(renderer);
    root.updateMatrixWorld(true);
    return worldPosition(root, 'Marker');
  };
  expect.soft(marker()).toEqual([4, 0, 0]);
  await play();
  await advance(0.25);
  expect.soft(marker()).toEqual([6, 0, 0]);
  const replacement = await renamedAttachmentGlb('Hip', 2);
  await ReactThreeTestRenderer.act(async () => fake.glbMeshes._resolve(GLB_PATH, replacement));
  await settleLoads();
  await advance();
  expect.soft(marker()).toEqual([8, 0, 0]);
  await pauseAt(0.75);
  await advance();
  expect.soft(marker()).toEqual([12, 0, 0]);
  await pauseAt(0.125);
  await advance();
  expect.soft(marker()).toEqual([7, 0, 0]);
  await stop();
  await advance();
  expect.soft(marker()).toEqual([6, 0, 0]);
});

it.each(['scene', 'embedded', 'tree'])(
  'carries Sword and a child through a %s clip and stop',
  async (source) => {
    const glb = await (source === 'scene' ? skeletonGlb() : animatedSkeletonGlb());
    if (source !== 'scene') {
      glb.animations = [
        new THREE.AnimationClip('turn', 1, [
          new THREE.QuaternionKeyframeTrack(
            'Hip.quaternion',
            [0, 1],
            [0, 0, 0, 1, 0, 0, Math.SQRT1_2, Math.SQRT1_2]
          ),
          new THREE.VectorKeyframeTrack('Armature.position', [0, 1], [0, 0, 0, 4, 0, 0]),
          new THREE.VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 0, 2, 0]),
          new THREE.QuaternionKeyframeTrack('Sword.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
        ]),
        new THREE.AnimationClip('idle', 1, [
          new THREE.QuaternionKeyframeTrack('Hip.quaternion', [0], [0, 0, 0, 1]),
        ]),
      ];
      applyRootScale(glb, { scale: 2, bake: true });
    }
    const scene = (active: boolean, disabled = false) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="Animation" id="Move"]
length = 1.0
tracks/0/type = "rotation_3d"
tracks/0/path = NodePath("Model/Skeleton3D:Hip")
tracks/0/keys = PackedFloat32Array(0,1,0,0,0,1,1,1,0,0,0.70710678,0.70710678)
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
[sub_resource type="AnimationNodeAnimation" id="turn"]
animation = &"turn"
[sub_resource type="AnimationNodeAnimation" id="idle"]
animation = &"idle"
[sub_resource type="AnimationNodeBlend2" id="mix"]
[sub_resource type="AnimationNodeBlendTree" id="tree"]
nodes/a/node = SubResource("turn")
nodes/b/node = SubResource("idle")
nodes/mix/node = SubResource("mix")
node_connections = [&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b"]
[node name="Root" type="Node3D"]
[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("tree")
anim_player = NodePath("../Model/AnimationPlayer")
active = true
parameters/mix/blend_amount = 0.5
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Skeleton3D" parent="Model" index="0"]
bones/1/rotation = Quaternion(0,0,0.5,0.866025)
bones/2/enabled = ${!disabled}
[node name="Copy" type="CopyTransformModifier3D" parent="Model/Skeleton3D"]
active = ${active}
setting_count = 1
settings/0/apply_bone_name = "Sword"
settings/0/reference_bone_name = "Hip"
settings/0/copy = 2
settings/0/relative = true
[node name="Marker" type="Node3D" parent="Model/Skeleton3D/Sword"]
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}`;
    const { renderer, update } = await mountWithPlayer(
      scene(false),
      source === 'tree' ? 'Root/Tree' : source === 'embedded' ? 'Root/Model/AnimationPlayer' : 'Root/Player',
      { withTree: source === 'tree', seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
    );
    await settleLoads();
    const advance = (delta = 0) => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, delta));
    function expectTurn(degrees: number, shift = 0) {
      const root = sceneRoot(renderer);
      root.updateMatrixWorld(true);
      expect(worldPosition(root, 'Hip')).toEqual([expect.closeTo(shift, 5), expect.closeTo(shift / 2, 5), 0]);
      const halfAngle = degToRad(degrees) / 2;
      for (const name of ['Sword', 'Marker']) {
        const q = root.getObjectByName(name)!.getWorldQuaternion(new THREE.Quaternion());
        expect(q.z).toBeCloseTo(Math.sin(halfAngle), 5);
        expect(q.w).toBeCloseTo(Math.cos(halfAngle), 5);
      }
    }
    const sword = sceneRoot(renderer).getObjectByName('Sword');
    expectTurn(60);
    for (const active of [true, false, true]) {
      await update(scene(active));
      await settleLoads();
      expect(sceneRoot(renderer).getObjectByName('Sword')).toBe(sword);
      expectTurn(active ? 120 : 60);
    }
    await play();
    await advance(0.5);
    const shift = source === 'scene' ? 0 : source === 'tree' ? 2 : 4;
    expectTurn(source === 'tree' ? 45 : 90, shift);
    await pauseAt(0.25);
    await advance();
    expectTurn(source === 'tree' ? 22.5 : 45, shift / 2);
    await stop();
    await advance();
    expectTurn(120);
    await update(scene(true, true));
    await settleLoads();
    expectTurn(60);
    await play();
    await advance(0.5);
    await stop();
    await advance();
    expectTurn(60);
  }
);

// resource_importer_scene.cpp:561-568
it.each([
  ['a joint of a root skeleton', 'Hip', true, false],
  ['a joint of a root skeleton with a modifier', 'Hip', true, true],
  ['a joint below a node', 'Hip', false, false],
  ['a joint below a node with a modifier', 'Hip', false, true],
  ['a node at the root', 'Armature', false, false],
])(
  'plays the imported position and scale keys of %s at a baked root scale',
  async (_, target, isRoot, hasModifier) => {
    const rootRig = nodesGlb(
      [
        { name: 'Hip', children: [2] },
        { name: 'Body', mesh: 0, skin: 0 },
        { name: 'Knee', translation: [0, 1, 0] },
      ],
      { skins: [{ joints: [0, 2] }] }
    );
    const glb = isRoot ? await createGLBMesh(animatedGlb(rootRig), NO_SIDECAR) : await referenceGlb();
    glb.animations = [
      new THREE.AnimationClip('move', 1, [
        new THREE.VectorKeyframeTrack(target + '.position', [0, 1], [0, 0, 0, 4, 0, 0]),
        new THREE.VectorKeyframeTrack(target + '.scale', [0, 1], [3, 3, 3, 3, 3, 3]),
      ]),
    ];
    applyRootScale(glb, { scale: 2, bake: true });
    const skeleton = isRoot ? 'Model/Skeleton3D' : 'Model/Armature/Skeleton3D';
    const modifier = `[node name="Copy" type="CopyTransformModifier3D" parent="${skeleton}"]
setting_count = 1
settings/0/apply_bone_name = "Knee"
settings/0/reference_bone_name = "Hip"
settings/0/copy = 2`;
    const { renderer } = await mountWithPlayer(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${hasModifier ? modifier : ''}`,
      'Root/Model/AnimationPlayer',
      { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
    );
    await settleLoads();
    await play();
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.5));
    const root = sceneRoot(renderer);
    root.updateMatrixWorld(true);
    expect(worldPosition(root, 'Hip')).toEqual([4, 0, 0]);
    expect(root.getObjectByName('Hip')!.getWorldScale(new THREE.Vector3()).x).toBeCloseTo(6);
  }
);

async function referenceGlb(shear = false, second = false) {
  return createGLBMesh(
    animatedGlb(
      nodesGlb(
        [
          { name: 'Armature', children: [1, 2] },
          { name: 'Hip', children: [5] },
          { name: 'Body', mesh: 0, skin: 0 },
          { name: 'Branch', children: [4], translation: [1, 0, 0] },
          { name: 'Target', translation: shear ? [0, 1, 0] : [2, 0, 0] },
          { name: 'Knee', translation: [0, 1, 0] },
          ...(second
            ? [{ name: 'Second', children: [7, 8] }, { name: 'Foot' }, { name: 'Shoe', mesh: 0, skin: 1 }]
            : []),
        ],
        { skins: [{ joints: [1, 5] }, ...(second ? [{ joints: [7] }] : [])] }
      )
    ),
    NO_SIDECAR
  );
}

const copyReference = `[node name="Copy" type="CopyTransformModifier3D" parent="Model/Armature/Skeleton3D"]
setting_count = 1
settings/0/apply_bone_name = "Hip"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../../Branch/Target")
settings/0/copy = 1`;

it.each(['embedded', 'tree', 'target only', 'sheared parent'])(
  'copies the moving glTF target in a %s clip',
  async (source) => {
    const shear = source === 'sheared parent';
    const glb = await referenceGlb(shear);
    const track = (name: string, x: number, end: number) =>
      new THREE.VectorKeyframeTrack(name + '.position', [0, 1], [x, 0, 0, end, 0, 0]);
    const only = source === 'target only';
    glb.animations = [
      new THREE.AnimationClip('follow', 1, [
        ...(shear ? [] : [track('Target', 2, 6)]),
        ...(only ? [] : [track('Branch', 1, 5), track('Armature', 0, -2), track('Hip', 0, 2)]),
      ]),
    ];
    if (only) glb.animations.push(new THREE.AnimationClip('unused', 1, [track('Branch', 1, 5)]));
    const { renderer } = await mountWithPlayer(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="AnimationNodeAnimation" id="follow"]
animation = &"follow"
[node name="Root" type="Node3D"]
[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("follow")
anim_player = NodePath("../Model/AnimationPlayer")
active = true
[node name="Model" parent="." instance=ExtResource("1")]
${
  shear
    ? `[node name="Branch" parent="Model" index="1"]
transform = Transform3D(1,1,0, 0,1,0, 0,0,1, 1,0,0)`
    : ''
}
${copyReference}`,
      source === 'tree' ? 'Root/Tree' : 'Root/Model/AnimationPlayer',
      { withTree: source === 'tree', seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
    );
    await settleLoads();
    const root = sceneRoot(renderer);
    const expectTarget = (x: number) => {
      root.updateMatrixWorld(true);
      expect(worldPosition(root, 'Target')).toEqual([x, shear ? 1 : 0, 0]);
      expect(worldPosition(root, 'Hip')).toEqual([x, shear ? 1 : 0, 0]);
    };
    const advance = (delta = 0) => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, delta));
    expectTarget(shear ? 2 : 3);
    await play();
    await advance(0.5);
    expectTarget(shear ? 4 : only ? 5 : 7);
    await pauseAt(0.25);
    await advance();
    expectTarget(shear ? 3 : only ? 4 : 5);
    await stop();
    await advance();
    expectTarget(shear ? 2 : 3);
    const group = root.getObjectByName('Armature')!.parent!.children.find((child) => !child.visible)!;
    expect(group.children).toHaveLength(only ? 0 : 1);
    for (const sample of [group, ...group.children]) {
      expect(sample.matrixAutoUpdate).toBe(false);
      expect(sample.matrixWorldAutoUpdate).toBe(false);
    }
  }
);

const socketReference = `[node name="Socket" type="BoneAttachment3D" parent="Model/Armature/Skeleton3D"]
bone_name = "Hip"
bone_idx = 0
${copyReference.replace('Armature', 'Second').replace('Hip', 'Foot').replace('Branch/Target', 'Armature/Skeleton3D/Socket')}`;

it.each(['bone only', 'position only', 'second rig', 'stationary armature'])(
  'releases spatial and bone channels when the tree blends to %s',
  async (next) => {
    const second = next === 'second rig' || next === 'stationary armature';
    const glb = await referenceGlb(false, second);
    glb.animations = [
      new THREE.AnimationClip('stretch', 1, [
        ...(next === 'second rig'
          ? [new THREE.VectorKeyframeTrack('Armature.position', [0], [2, 0, 0])]
          : []),
        new THREE.VectorKeyframeTrack('Hip.scale', [0], [3, 1, 1]),
        new THREE.VectorKeyframeTrack('Knee.position', [0], [0, 5, 0]),
        new THREE.QuaternionKeyframeTrack('Knee.quaternion', [0], [0, 0, 1, 0]),
        new THREE.VectorKeyframeTrack('Branch.scale', [0], [3, 1, 1]),
        new THREE.VectorKeyframeTrack('Branch.position', [0], [5, 0, 0]),
      ]),
      new THREE.AnimationClip('move', 1, [
        ...(second
          ? [new THREE.VectorKeyframeTrack('Foot.scale', [0], [5, 1, 1])]
          : [new THREE.VectorKeyframeTrack('Hip.position', [0], [0, 0, 0])]),
        ...(next === 'position only'
          ? [new THREE.VectorKeyframeTrack('Branch.position', [0], [3, 0, 0])]
          : []),
      ]),
    ];
    const bind = vi.spyOn(THREE.AnimationMixer.prototype, 'clipAction');
    onTestFinished(() => bind.mockRestore());
    const { renderer } = await mountWithPlayer(
      `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="AnimationNodeAnimation" id="stretch"]
animation = &"stretch"
[sub_resource type="AnimationNodeAnimation" id="move"]
animation = &"move"
[sub_resource type="AnimationNodeBlend2" id="mix"]
[sub_resource type="AnimationNodeBlendTree" id="tree"]
nodes/a/node = SubResource("stretch")
nodes/b/node = SubResource("move")
nodes/mix/node = SubResource("mix")
node_connections = [&"output", 0, &"mix", &"mix", 0, &"a", &"mix", 1, &"b"]
[node name="Root" type="Node3D"]
[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("tree")
anim_player = NodePath("../Model/AnimationPlayer")
active = true
parameters/mix/blend_amount = 0.5
[node name="Model" parent="." instance=ExtResource("1")]
${copyReference}
${second ? socketReference : ''}`,
      'Root/Tree',
      { withTree: true, seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
    );
    await settleLoads();
    const root = sceneRoot(renderer);
    const advance = async (x: number, blended: boolean) => {
      await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
      root.updateMatrixWorld(true);
      expect(worldPosition(root, 'Target')).toEqual([x, 0, 0]);
      expect(worldPosition(root, 'Hip')).toEqual([x, 0, 0]);
      expect(root.getObjectByName('Hip')!.scale.x).toBe(blended ? 2 : 1);
      const knee = root.getObjectByName('Knee')!;
      expect(knee.position.y).toBe(blended ? 3 : 1);
      expect(knee.quaternion.z).toBeCloseTo(blended ? Math.SQRT1_2 : 0);
      if (second) {
        expect(root.getObjectByName('Foot')!.scale.x).toBe(blended ? 3 : 5);
        expect(worldPosition(root, 'Socket')).toEqual([x, 0, 0]);
        expect(worldPosition(root, 'Foot')).toEqual([x, 0, 0]);
      }
    };
    await play();
    await advance(next === 'position only' ? 8 : 7, true);
    const actions = new Set(bind.mock.results.map((result) => result.value as THREE.AnimationAction));
    for (const action of actions) action.setEffectiveWeight(action.getClip().name === 'move' ? 1 : 0);
    await advance(next === 'position only' ? 5 : 3, false);
  }
);

it('updates every rig reading the same animated glTF target', async () => {
  const rigs = Array.from({ length: 32 }, (_, i) => i);
  const glb = await createGLBMesh(
    animatedGlb(
      nodesGlb(
        [
          ...rigs.flatMap((i) => [
            { name: 'Rig' + i, children: [3 * i + 1, 3 * i + 2] },
            { name: 'Hip' + i },
            { name: 'Body' + i, mesh: 0, skin: i },
          ]),
          { name: 'Branch', children: [3 * rigs.length + 1] },
          { name: 'Target', translation: [2, 0, 0] },
        ],
        { skins: rigs.map((i) => ({ joints: [3 * i + 1] })) }
      )
    ),
    NO_SIDECAR
  );
  glb.animations = [
    new THREE.AnimationClip('follow', 1, [new THREE.VectorKeyframeTrack('Target.position', [0], [6, 0, 0])]),
  ];
  const { renderer } = await mountWithPlayer(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${rigs.map((i) => copyReference.replace('Armature', 'Rig' + i).replace('Hip', 'Hip' + i)).join('\n')}`,
    'Root/Model/AnimationPlayer',
    { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
  );
  await settleLoads();
  await play();
  await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
  const root = sceneRoot(renderer);
  root.updateMatrixWorld(true);
  for (const i of rigs) expect(worldPosition(root, 'Hip' + i)).toEqual([6, 0, 0]);
});

it('copies an animated bone attachment into a rig with no tracks', async () => {
  const glb = await referenceGlb(false, true);
  glb.animations = [
    new THREE.AnimationClip('reach', 1, [new THREE.VectorKeyframeTrack('Hip.position', [0], [6, 0, 0])]),
  ];
  const { renderer } = await mountWithPlayer(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${socketReference}`,
    'Root/Model/AnimationPlayer',
    { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
  );
  await settleLoads();
  const root = sceneRoot(renderer);
  const advance = async (x: number) => {
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
    root.updateMatrixWorld(true);
    for (const name of ['Hip', 'Socket', 'Foot']) expect(worldPosition(root, name), name).toEqual([x, 0, 0]);
  };
  await play();
  await advance(6);
  await stop();
  await advance(0);
});

it('plays on from where it drew when a modifier of its rig rebuilds the mixer', async () => {
  const glb = await referenceGlb();
  glb.animations = [
    new THREE.AnimationClip('reach', 1, [
      new THREE.VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 10, 0, 0]),
      new THREE.VectorKeyframeTrack('Branch.position', [0, 1], [0, 0, 0, 10, 0, 0]),
    ]),
  ];
  const scene = (isActive: boolean) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${copyReference}
active = ${isActive}`;
  const { renderer, update } = await mountWithPlayer(scene(false), 'Root/Model/AnimationPlayer', {
    seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb),
  });
  await settleLoads();
  const branch = sceneRoot(renderer).getObjectByName('Branch')!;
  const mixers = vi.spyOn(THREE.AnimationMixer.prototype, 'clipAction');
  onTestFinished(() => mixers.mockRestore());
  await play();
  await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(3, 0.1));
  expect(branch.position.x).toBeCloseTo(3);
  await update(scene(true));
  await settleLoads();
  expect(mixers).toHaveBeenCalled();
  await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
  expect(branch.position.x).toBeCloseTo(4);
});

describe('a timed modifier over the held pose of an inactive GLB player', () => {
  const SKELETON = 'Root/Model/Skeleton3D';
  const OTHER_MODIFIER = `[node name="Off" type="LookAtModifier3D" parent="Model/Skeleton3D"]
active = false
`;
  const ATTACHMENTS = `[node name="Seat" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_name = "Hip"
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D/Seat"]
remote_path = NodePath("../../../../Relayed")
[node name="Relayed" type="Node3D" parent="."]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "driven"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
override_pose = true
`;

  function scene(isActive: boolean, attachments: string): string {
    return `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 5, 0, 5)
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Look" type="LookAtModifier3D" parent="Model/Skeleton3D"]
target_node = NodePath("../../../Target")
bone_name = "Hip"
forward_axis = 4
primary_rotation_axis = 1
duration = 1.0
${attachments}[node name="AnimationPlayer" parent="Model"]
active = ${isActive}`;
  }

  /** The clip holds Hip still and moves Prop, which shows whether the clip plays. */
  async function mountTurning(attachments = '') {
    const glb = await animatedSkeletonGlb();
    const prop = new THREE.Object3D();
    prop.name = 'Prop';
    glb.add(prop);
    glb.animations = [
      new THREE.AnimationClip('still', 1, [
        new THREE.QuaternionKeyframeTrack('Hip.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
        new THREE.VectorKeyframeTrack('Prop.position', [0, 1], [0, 0, 0, 10, 0, 0]),
      ]),
    ];
    const { renderer, update, bonePoses } = await mountWithPlayer(
      scene(true, attachments),
      'Root/Model/AnimationPlayer',
      { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
    );
    await settleLoads();
    const frames = async (count: number) => {
      const drawn: { turn: number; x: number }[] = [];
      for (let frame = 0; frame < count; frame++) {
        await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
        const root = sceneRoot(renderer);
        root.updateMatrixWorld(true);
        const { y, w } = root.getObjectByName('Hip')!.getWorldQuaternion(new THREE.Quaternion());
        drawn.push({ turn: 2 * Math.atan2(y, w), x: root.getObjectByName('Prop')!.position.x });
      }
      return drawn;
    };
    await play();
    const { turn, x } = (await frames(4)).at(-1)!;
    expect(turn).toBeGreaterThan(0);
    const writes = vi.fn();
    const setInactive = async () => {
      await update(scene(false, attachments));
      bonePoses.subscribe(SKELETON, writes);
      writes.mockClear();
    };
    const edit = (more: string) => update(scene(false, attachments + more));
    return { renderer, frames, setInactive, edit, bonePoses, writes, held: { turn, x } };
  }

  it.each([
    ['alone', ''],
    ['beside bone attachments', ATTACHMENTS],
  ])('goes on with its turn %s and ends it, as Godot does', async (_what, attachments) => {
    const { frames, setInactive, held } = await mountTurning(attachments);
    await setInactive();
    const drawn = await frames(10);
    expect(drawn.map(({ x }) => x)).toEqual(Array(10).fill(expect.closeTo(held.x)));
    expect(drawn[1]!.turn).toBeGreaterThan(held.turn);
    expect(drawn[1]!.turn).toBeLessThan(Math.PI / 4);
    expect(drawn.at(-1)!.turn).toBeCloseTo(Math.PI / 4);
  });

  it('moves the target of a relay on, over a sample that another player made since', async () => {
    const { renderer, frames, setInactive } = await mountTurning(ATTACHMENTS);
    await setInactive();
    await frames(2);
    const relayed = objectAt(sceneRoot(renderer), 'Relayed');
    const other: MovedTargets = new MovedTargets([relayed], () => {
      if (other.shows(relayed)) relayed.position.x = 90;
    });
    other.noteSample(nextWrite());
    relayed.position.x = 90;
    await frames(1);
    expect(relayed.position.x).not.toBe(90);
  });

  it('goes on with the turn after an edit that binds the clips again', async () => {
    const { frames, setInactive, edit } = await mountTurning();
    await setInactive();
    const before = (await frames(2)).at(-1)!.turn;
    await edit(OTHER_MODIFIER);
    const [first, second] = await frames(2);
    expect(first!.turn).toBeGreaterThan(before);
    expect(second!.turn).toBeGreaterThan(first!.turn);
  });

  it('moves the target of a relay on that was on its way at such an edit', async () => {
    const { renderer, frames, setInactive, edit } = await mountTurning(ATTACHMENTS);
    await setInactive();
    await frames(2);
    const relayed = objectAt(sceneRoot(renderer), 'Relayed');
    const other: MovedTargets = new MovedTargets([relayed], () => {
      if (other.shows(relayed)) relayed.position.x = 90;
    });
    other.noteSample(nextWrite());
    relayed.position.x = 90;
    await edit('[node name="More" type="Node3D" parent="."]\n');
    await frames(1);
    expect(relayed.position.x).not.toBe(90);
  });

  it('frees the samples of the player once another node is selected', async () => {
    const { renderer, frames } = await mountTurning();
    const objectCount = () => subtreeObjects(sceneRoot(renderer)).length;
    const playing = objectCount();
    await select(null);
    expect(objectCount()).toBeLessThan(playing);
    await select('Root/Model/AnimationPlayer');
    await play();
    await frames(1);
    expect(objectCount()).toBe(playing);
  });

  it('writes the pose no more once the turn has ended', async () => {
    const { frames, setInactive, writes } = await mountTurning();
    await setInactive();
    await frames(10);
    writes.mockClear();
    await frames(3);
    expect(writes).not.toHaveBeenCalled();
  });

  it.each([
    ['leaves the skeleton to another player that writes it', false],
    ['takes the skeleton back once another player releases it', true],
  ])('%s during the turn', async (_what, isReleased) => {
    const { frames, setInactive, bonePoses, writes } = await mountTurning();
    await setInactive();
    await frames(1);
    bonePoses.set(SKELETON, {
      bones: new Map([['Hip', { rotation: [new THREE.Quaternion()] }]]),
      playback: new ModifierPlayback(),
      step: { delta: 0, restarts: true },
    });
    await frames(1);
    if (isReleased) bonePoses.set(SKELETON, null);
    writes.mockClear();
    await frames(3);
    expect(writes.mock.calls.length > 0).toBe(isReleased);
  });

  it('stands while the tab is paused', async () => {
    const { frames, setInactive, writes } = await mountTurning();
    await setInactive();
    await frames(1);
    await pause();
    writes.mockClear();
    await frames(3);
    expect(writes).not.toHaveBeenCalled();
  });
});

describe('a skeleton that follows the held pose of a GLB player through an attachment', () => {
  const scene = (isActive: boolean) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[node name="Root" type="Node3D"]
[node name="Follower" type="Skeleton3D" parent="."]
bones/0/name = "Bone"
[node name="Drawn" type="BoneAttachment3D" parent="Follower"]
bone_idx = 0
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Copy" type="CopyTransformModifier3D" parent="Model/Skeleton3D"]
setting_count = 1
settings/0/apply_bone_name = "Hip"
settings/0/reference_bone_name = "Hip"
settings/0/copy = 2
settings/0/relative = false
[node name="Seat" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_name = "Hip"
[node name="Driver" type="BoneAttachment3D" parent="Model/Skeleton3D/Seat"]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../../../../Follower")
override_pose = true
[node name="AnimationPlayer" parent="Model"]
active = ${isActive}`;

  it.each([
    ['is paused', async () => pause()],
    ['is inactive', async (update: (source: string) => Promise<void>) => update(scene(false))],
  ])('reaches the pose while the player %s', async (_state, hold) => {
    const glb = await animatedSkeletonGlb();
    glb.animations = [
      new THREE.AnimationClip('slide', 1, [
        new THREE.VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 10, 0, 0]),
      ]),
    ];
    const { renderer, update } = await mountWithPlayer(scene(true), 'Root/Model/AnimationPlayer', {
      seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb),
    });
    await settleLoads();
    const frames = (count: number) =>
      ReactThreeTestRenderer.act(async () => renderer.advanceFrames(count, 0.1));
    const x = (name: string) => objectAt(sceneRoot(renderer), name).position.x;
    await play();
    await frames(3);
    await hold(update);
    await frames(3);
    expect(x('Seat')).toBeCloseTo(3);
    expect(x('Drawn')).toBeCloseTo(3);
  });
});

it.each([
  ['Root/Player', 'speed_scale = 2.0'],
  ['Root/Model/AnimationPlayer', ''],
])('gives a modifier the seconds of the frame at any speed scale: %s', async (player, speedScale) => {
  const glb = await animatedSkeletonGlb();
  const turn = [0, 0, 0, 1, 0, 0, Math.sin(1), Math.cos(1)];
  glb.animations = [
    new THREE.AnimationClip('turn', 1, [new THREE.QuaternionKeyframeTrack('Hip.quaternion', [0, 1], turn)]),
  ];
  const { renderer } = await mountWithPlayer(
    `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]
[sub_resource type="Animation" id="Turn"]
length = 1.0
tracks/0/type = "rotation_3d"
tracks/0/path = NodePath("Model/Skeleton3D:Hip")
tracks/0/keys = PackedFloat32Array(0,1,0,0,0,1,1,1,0,0,${Math.sin(1)},${Math.cos(1)})
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"turn": SubResource("Turn")}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Limit" type="LimitAngularVelocityModifier3D" parent="Model/Skeleton3D"]
max_angular_velocity = 0.5
chain_count = 1
chains/0/root_bone_name = "Hip"
chains/0/end_bone_name = "Hip"
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
${speedScale}`,
    player,
    { seed: (fake) => seedGlbInstance(fake, GLB_PATH, glb) }
  );
  await settleLoads();
  await play();
  const turns: number[] = [];
  for (let frame = 0; frame < 3; frame++) {
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1));
    const root = sceneRoot(renderer);
    root.updateMatrixWorld(true);
    const { z, w } = root.getObjectByName('Hip')!.getWorldQuaternion(new THREE.Quaternion());
    turns.push(2 * Math.atan2(z, w));
  }
  expect(turns[1]! - turns[0]!).toBeCloseTo(0.05, 4);
  expect(turns[2]! - turns[1]!).toBeCloseTo(0.05, 4);
});
