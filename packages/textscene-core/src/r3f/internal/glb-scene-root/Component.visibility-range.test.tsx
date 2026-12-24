/**
 * Godot imports each GLB node with a mesh as a MeshInstance3D, so an override node in the
 * instancing scene gives it `visibility_range_*`, `transparency`, `cast_shadow` and a visibility
 * parent, and another node can name it as its own. Driven by one scene render from 11 units.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { GLTF_MODE_TRIANGLES } from '../../../godot/import/gltf';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { settleLoads } from '../../testing/settleLoads';
import { TscnParser } from '../../../parser/TscnParser';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { SceneStack } from '../../testing/SceneStack';
import { NodeTree } from '../../testing/NodeTree';
import { manualCameraAt, renderScene } from '../../testing/renderScene';
import { castsSunShadowFrom, drawsColour } from '../../testing/threePasses';
import { untilTranslated } from '../../../nodes/3d/testing/translatedMaterial';
import { BoundNodeMaterial } from '../../../shaders/uniforms/boundMaterial';
import { albedoHex } from '../../../nodes/3d/testing/surfaceUniforms';
import { NodePathProvider } from '../../contexts/NodePathContext';
import { GLBSceneRoot } from './Component';
import { VisibilityParentScope } from '../../visibilityRange/VisibilityParentContext';
import '../../../nodes/3d/meshinstance3d/index.r3f';
import '../../../nodes/base/node3d/index.r3f';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { glbRootAt } from '../../../resources/glbRoot';

const GLB_PATH = 'res://lamp.glb';

const RESOURCES: TscnInternalResource[] = [
  { id: 'Box_1', type: 'BoxMesh', data: {} },
  { id: 'Green_1', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 1, 0, 1)' } },
];

/** A box named Proxy with `proxyLines`, then Lamp, which instances the GLB, with `lines`. */
function hostScene(lines: string, proxyLines: string): { root: TscnNode; lamp: TscnNode } {
  const scene = new TscnParser().parse(
    `[gd_scene format=3]\n\n[ext_resource type="PackedScene" path="${GLB_PATH}" id="1"]\n\n` +
      `[sub_resource type="BoxMesh" id="Box_1"]\n\n[node name="Root" type="Node3D"]\n\n` +
      `[node name="Proxy" type="MeshInstance3D" parent="."]\nmesh = SubResource("Box_1")\n${proxyLines}\n` +
      `[node name="Lamp" parent="." instance=ExtResource("1")]\n${lines}`
  );
  const root = scene.nodes[0]!;
  const lamp = root.children.find((child) => child.name === 'Lamp')!;
  const others = root.children.filter((child) => child !== lamp);
  return { root: { ...root, children: others }, lamp };
}

/** A GLB of one triangle mesh named Single. */
const SINGLE_GLB_NODES: Parameters<typeof nodesGlb>[0] = [{ name: 'Single', mesh: 0 }];

/**
 * The host and the GLB, rendered once from a camera 11 units from the triangle's centre, with
 * Lamp instancing a GLB of `glbNodes`, which hold a triangle mesh named Single.
 */
async function render(lines: string, proxyLines = '', glbNodes = SINGLE_GLB_NODES, glbExtra = {}) {
  const fake = createFakeResourceLoader();
  fake.glbMeshes.seed(GLB_PATH, await createGLBMesh(nodesGlb(glbNodes, glbExtra), NO_SIDECAR));
  const camera = manualCameraAt({ x: 0.5, y: 0.5, z: 11 });
  const renderer = await ReactThreeTestRenderer.create(hostTree(fake, lines, proxyLines), { camera });
  await settleLoads();
  await renderScene(renderer, camera);
  const scene = renderer.scene.instance as THREE.Scene;
  const objectNamed = (name: string) => scene.getObjectByName(name) as THREE.Mesh;
  /** Renders the host again from a fresh parse of `nextLines`, as an edit to the scene does. */
  const edit = async (nextLines: string) => {
    await ReactThreeTestRenderer.act(async () => {
      await renderer.update(hostTree(fake, nextLines, proxyLines));
    });
    await renderScene(renderer, camera);
  };
  return { renderer, edit, objectNamed, single: objectNamed('Single'), proxy: objectNamed('Proxy') };
}

function hostTree(fake: ReturnType<typeof createFakeResourceLoader>, lines: string, proxyLines: string) {
  const { root, lamp } = hostScene(lines, proxyLines);
  const model = glbRootAt(lamp, GLB_PATH);
  return (
    <SceneStack loader={fake.loader} scene={{ internalResources: RESOURCES }}>
      <NodeTree node={root} path="Root" />
      <NodePathProvider path="Root/Lamp">
        <VisibilityParentScope node={model} path="Root/Lamp">
          <GLBSceneRoot node={model} />
        </VisibilityParentScope>
      </NodePathProvider>
    </SceneStack>
  );
}

describe('a GLB mesh visibility range', () => {
  it('draws a GLB mesh with no override', async () => {
    const { single } = await render('');
    expect(drawsColour(single)).toBe(true);
  });

  it('draws nothing of a GLB mesh past the end its override sets', async () => {
    const { single } = await render('\n[node name="Single" parent="Lamp"]\nvisibility_range_end = 10.0\n');
    expect(drawsColour(single)).toBe(false);
  });

  it('casts no sun shadow from a GLB mesh short of its begin', async () => {
    const { single } = await render('\n[node name="Single" parent="Lamp"]\nvisibility_range_begin = 12.0\n');
    expect(castsSunShadowFrom(single)).toBe(false);
  });

  it('blends a SELF GLB mesh at the eased alpha across its end margin', async () => {
    // smoothstep(1 - (11 - 8) / 4) = 0.15625, and 0.15625 × 255 = 39.84 truncates to 39.
    const { single } = await render(
      '\n[node name="Single" parent="Lamp"]\nvisibility_range_end = 10.0\n' +
        'visibility_range_end_margin = 2.0\nvisibility_range_fade_mode = 1\n'
    );
    expect(single.material).toMatchObject({ transparent: true, depthWrite: false, opacity: 39 / 255 });
  });

  it('fades the material a GLB mesh override puts on its surface', async () => {
    const { single } = await render(
      '\n[node name="Single" parent="Lamp"]\nsurface_material_override/0 = SubResource("Green_1")\n' +
        'visibility_range_end = 10.0\nvisibility_range_end_margin = 2.0\nvisibility_range_fade_mode = 1\n'
    );
    const drawn = (await untilTranslated(single)).material as THREE.Material;
    expect([drawn.opacity, albedoHex(drawn)]).toEqual([39 / 255, '00ff00']);
  });

  it('keeps a GLB mesh’s faded material across an edit to the scene', async () => {
    const lines =
      '\n[node name="Single" parent="Lamp"]\nvisibility_range_end = 10.0\n' +
      'visibility_range_end_margin = 2.0\nvisibility_range_fade_mode = 1\n';
    const { edit, single } = await render(lines);
    const faded = single.material;
    await edit(lines);
    expect(single.material).toBe(faded);
  });

  it('applies an edited override to the GLB mesh it keeps', async () => {
    const { edit, single } = await render('\n[node name="Single" parent="Lamp"]\ncast_shadow = 1\n');
    await edit('\n[node name="Single" parent="Lamp"]\ncast_shadow = 0\n');
    expect(single.castShadow).toBe(false);
  });

  it('casts no shadow from a GLB mesh whose override turns cast_shadow off', async () => {
    const { single } = await render('\n[node name="Single" parent="Lamp"]\ncast_shadow = 0\n');
    expect(single.castShadow).toBe(false);
  });

  it('gives the GLB mesh its shadow back on unmount (edge case)', async () => {
    const { renderer, single } = await render(
      '\n[node name="Single" parent="Lamp"]\nvisibility_range_end = 10.0\n' +
        'visibility_range_end_margin = 2.0\nvisibility_range_fade_mode = 1\ncast_shadow = 0\n'
    );
    await ReactThreeTestRenderer.act(async () => {
      await renderer.unmount();
    });
    expect(single.castShadow).toBe(true);
  });

  it('gives the GLB mesh its own material back on unmount (edge case)', async () => {
    const { renderer, single } = await render(
      '\n[node name="Single" parent="Lamp"]\nvisibility_range_end = 10.0\n' +
        'visibility_range_end_margin = 2.0\nvisibility_range_fade_mode = 1\n'
    );
    await untilTranslated(single);
    await ReactThreeTestRenderer.act(async () => {
      await renderer.unmount();
    });
    expect(single.material).not.toBeInstanceOf(BoundNodeMaterial);
  });
});

/** A DEPENDENCIES range the camera, 11 units away, is inside. */
const PROXY_IN_RANGE = 'visibility_range_begin = 5.0\nvisibility_range_fade_mode = 2\n';

describe('a GLB mesh as a visibility parent or a dependant', () => {
  const proxyNamesSingle = (singleRange: string) =>
    `\n[node name="Single" parent="Lamp"]\n${singleRange}\nvisibility_range_fade_mode = 2\n\n` +
    `[node name="Detail" type="MeshInstance3D" parent="."]\nmesh = SubResource("Box_1")\n` +
    `visibility_parent = NodePath("../Lamp/Single")\n`;

  it('hides the host node that names it while it draws inside its range', async () => {
    const { renderer } = await render(proxyNamesSingle('visibility_range_begin = 5.0'));
    const detail = (renderer.scene.instance as THREE.Scene).getObjectByName('Detail') as THREE.Mesh;
    expect(drawsColour(detail)).toBe(false);
  });

  it('shows the host node that names it once the camera is short of its begin', async () => {
    const { renderer, single } = await render(proxyNamesSingle('visibility_range_begin = 12.0'));
    const detail = (renderer.scene.instance as THREE.Scene).getObjectByName('Detail') as THREE.Mesh;
    expect([drawsColour(single), drawsColour(detail)]).toEqual([false, true]);
  });

  it('hides a GLB mesh whose override names a host parent inside its range', async () => {
    const { single } = await render(
      '\n[node name="Single" parent="Lamp"]\nvisibility_parent = NodePath("../../Proxy")\n',
      PROXY_IN_RANGE
    );
    expect(drawsColour(single)).toBe(false);
  });

  it('takes the visibility parent of the node that instances the GLB', async () => {
    const { single } = await render('visibility_parent = NodePath("../Proxy")\n', PROXY_IN_RANGE);
    expect(drawsColour(single)).toBe(false);
  });

  it('gives a typed node under a GLB node the visibility parent that node takes', async () => {
    const { objectNamed } = await render(
      'visibility_parent = NodePath("../Proxy")\n\n' +
        '[node name="Detail" type="MeshInstance3D" parent="Lamp/Group"]\nmesh = SubResource("Box_1")\n',
      PROXY_IN_RANGE,
      [
        { name: 'Group', children: [1] },
        { name: 'Single', mesh: 0 },
      ]
    );
    expect(drawsColour(objectNamed('Detail'))).toBe(false);
  });

  const GROUP_OF_SINGLE: Parameters<typeof nodesGlb>[0] = [
    { name: 'Group', children: [1] },
    { name: 'Single', mesh: 0 },
  ];

  it('hides a typed node whose own visibility parent names a GLB node, by the path Godot gives both', async () => {
    const { objectNamed } = await render(
      '\n[node name="Single" parent="Lamp/Group"]\nvisibility_range_begin = 5.0\nvisibility_range_fade_mode = 2\n\n' +
        '[node name="Detail" type="MeshInstance3D" parent="Lamp/Group"]\nmesh = SubResource("Box_1")\n' +
        'visibility_parent = NodePath("../Single")\n',
      '',
      GROUP_OF_SINGLE
    );
    expect(drawsColour(objectNamed('Detail'))).toBe(false);
  });

  it('hides a host node that names a typed node under a GLB node as its visibility parent', async () => {
    const { objectNamed } = await render(
      '\n[node name="Detail" type="MeshInstance3D" parent="Lamp/Group"]\nmesh = SubResource("Box_1")\n' +
        'visibility_range_begin = 5.0\nvisibility_range_fade_mode = 2\n\n' +
        '[node name="Far" type="MeshInstance3D" parent="."]\nmesh = SubResource("Box_1")\n' +
        'visibility_parent = NodePath("../Lamp/Group/Detail")\n',
      '',
      GROUP_OF_SINGLE
    );
    expect(drawsColour(objectNamed('Far'))).toBe(false);
  });

  it('gives a typed node no visibility parent under a GLB node whose own names itself (edge case)', async () => {
    const { objectNamed } = await render(
      'visibility_parent = NodePath("../Proxy")\n\n[node name="Group" parent="Lamp"]\n' +
        'visibility_parent = NodePath(".")\n\n' +
        '[node name="Detail" type="MeshInstance3D" parent="Lamp/Group/Inner"]\nmesh = SubResource("Box_1")\n',
      PROXY_IN_RANGE,
      [
        { name: 'Group', children: [1] },
        { name: 'Inner', children: [2] },
        { name: 'Single', mesh: 0 },
      ]
    );
    expect(drawsColour(objectNamed('Detail'))).toBe(true);
  });

  it('passes on no visibility parent from a GLB node whose own names itself (edge case)', async () => {
    const { single } = await render(
      'visibility_parent = NodePath("../Proxy")\n\n[node name="Group" parent="Lamp"]\nvisibility_parent = NodePath(".")\n',
      PROXY_IN_RANGE,
      [
        { name: 'Group', children: [1] },
        { name: 'Single', mesh: 0 },
      ]
    );
    expect(drawsColour(single)).toBe(true);
  });
});

describe('a GODOT_single_root GLB, whose glTF node 0 is the instancing node', () => {
  const worldOriginOf = (object: THREE.Object3D) => object.getWorldPosition(new THREE.Vector3()).toArray();
  const SINGLE_ROOT = { extensionsUsed: ['GODOT_single_root'] };
  const NODES: Parameters<typeof nodesGlb>[0] = [
    { name: 'RootNode', mesh: 0, translation: [0, 0, -1], children: [1] },
    { name: 'Child', children: [2] },
    { name: 'Grand', mesh: 0 },
  ];

  it('culls node 0 by the visibility range the instancing node writes', async () => {
    const { objectNamed } = await render('visibility_range_end = 10.0\n', '', NODES, SINGLE_ROOT);
    expect([drawsColour(objectNamed('RootNode')), drawsColour(objectNamed('Grand'))]).toEqual([false, true]);
  });

  it('resolves a deep override by the path below the instancing node', async () => {
    const { objectNamed } = await render(
      '\n[node name="Grand" parent="Lamp/Child"]\nvisibility_range_end = 10.0\n',
      '',
      NODES,
      SINGLE_ROOT
    );
    expect(drawsColour(objectNamed('Grand'))).toBe(false);
  });

  it('keeps node 0 at its own transform while the instancing node writes none', async () => {
    const { objectNamed } = await render('', '', NODES, SINGLE_ROOT);
    expect(worldOriginOf(objectNamed('RootNode'))).toEqual([0, 0, -1]);
  });

  it('puts node 0 at the transform the instancing node writes (edge case)', async () => {
    const { objectNamed } = await render(
      'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 5)\n',
      '',
      NODES,
      SINGLE_ROOT
    );
    expect(worldOriginOf(objectNamed('RootNode'))).toEqual([0, 0, 5]);
  });

  it('gives node 0 its own transform back once the instancing node stops writing one', async () => {
    const { edit, objectNamed } = await render(
      'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 5)\n',
      '',
      NODES,
      SINGLE_ROOT
    );
    await edit('');
    expect(worldOriginOf(objectNamed('RootNode'))).toEqual([0, 0, -1]);
  });
});

describe('a skinned GLB mesh below a Skeleton3D', () => {
  /** In front of the camera, 41 units from it. */
  const ARMATURE_OFFSET = [0, 0, -30] as const;

  /** The host and the rig, whose Armature is 30 units behind the origin and whose triangle draws at the origin. */
  async function renderRig(rangeEnd: number, unusedVertex = false) {
    const rig = await createGLBMesh(skinnedRigGlb(ARMATURE_OFFSET, { unusedVertex }), NO_SIDECAR);
    const rigidLines = unusedVertex
      ? `\n[node name="Rigid" parent="Lamp"]\nvisibility_range_end = ${rangeEnd}\n`
      : '';
    return renderBody(rig, 'Lamp/Armature/Skeleton3D', rangeEnd, rigidLines);
  }

  async function renderBody(rig: THREE.Object3D, skeleton: string, rangeEnd: number, otherLines = '') {
    const fake = createFakeResourceLoader();
    fake.glbMeshes.seed(GLB_PATH, rig);
    const camera = manualCameraAt({ x: 0.5, y: 0.5, z: 11 });
    const lines = `\n[node name="Body" parent="${skeleton}"]\nvisibility_range_end = ${rangeEnd}\n`;
    const renderer = await ReactThreeTestRenderer.create(hostTree(fake, lines + otherLines, ''), { camera });
    onTestFinished(() => renderer.unmount());
    await settleLoads();
    await renderScene(renderer, camera);
    const { instance } = renderer.scene;
    const body = instance.getObjectByName('Body')!;
    const mesh = (body instanceof THREE.Mesh ? body : body.children[0]) as THREE.SkinnedMesh;
    const rigid = instance.getObjectByName('Rigid') as THREE.Mesh;
    return { mesh, rigid, update: () => renderScene(renderer, camera) };
  }

  it('measures its range from the posed triangle, 11 units from the camera', async () => {
    expect(drawsColour((await renderRig(10)).mesh)).toBe(false);
    expect(drawsColour((await renderRig(20)).mesh)).toBe(true);
    expect(drawsColour((await renderRig(60)).mesh)).toBe(true);
  });

  it.each([10, 20])('uses only indexed vertices for both meshes at range %d', async (rangeEnd) => {
    const { mesh, rigid } = await renderRig(rangeEnd, true);
    expect(drawsColour(mesh)).toBe(rangeEnd === 20);
    expect(drawsColour(rigid)).toBe(rangeEnd === 20);
  });

  it('follows the hip out of range and back with the armature stationary', async () => {
    const { mesh, update } = await renderRig(20);
    const hip = mesh.skeleton.bones[0]!;
    const start = hip.position.clone();
    expect(drawsColour(mesh)).toBe(true);
    hip.position.z -= 15;
    await update();
    expect(drawsColour(mesh)).toBe(false);
    hip.position.copy(start);
    await update();
    expect(drawsColour(mesh)).toBe(true);
  });

  it.each([
    [28, false],
    [31, true],
  ])('measures an end of %s from the centre of its vertices at a baked root scale', async (end, isDrawn) => {
    // The triangle is 1 wide and high, so its box at scale 40 has its centre 29.7 units away.
    const rig = await createGLBMesh(skinnedRigGlb([0, 0, 0], { isBare: true }), NO_SIDECAR);
    applyRootScale(rig, { scale: 40, bake: true });
    expect(drawsColour((await renderBody(rig, 'Lamp/Skeleton3D', end)).mesh)).toBe(isDrawn);
  });

  it.each([
    [44, false],
    [47, true],
  ])('takes a surface without weights into the box of an end of %s', async (end, isDrawn) => {
    // It adds x 40 to 80 at scale 40, so the box of both surfaces has its centre 45.4 units away.
    const rig = await createGLBMesh(
      skinnedRigGlb([0, 0, 0], { isBare: true, unskinnedModes: [GLTF_MODE_TRIANGLES] }),
      NO_SIDECAR
    );
    const [, unweighted] = rig.getObjectByName('Body')!.children as THREE.Mesh[];
    unweighted!.geometry = unweighted!.geometry.clone().translate(1, 0, 0);
    applyRootScale(rig, { scale: 40, bake: true });
    expect(drawsColour((await renderBody(rig, 'Lamp/Skeleton3D', end)).mesh)).toBe(isDrawn);
  });
});
