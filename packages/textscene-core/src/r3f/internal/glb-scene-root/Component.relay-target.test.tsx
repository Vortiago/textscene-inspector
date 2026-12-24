import { describe, expect, it, onTestFinished } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { translated } from '../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { meshInstanceSurfaces } from '../../../resources/formats/glb/meshInstances';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import { parseTscnContent } from '../../../scene/parseScene';
import { useSelection, type SelectionContextValue } from '../../contexts/SelectionContext';
import { trackTargetFinder } from '../../animation/trackTargets';
import { DispatchedScene } from '../../testing/DispatchedScene';
import { mountRuntimePlayers, mountWithPlayer, play, sceneRoot, stop } from '../../testing/animationPlayback';
import { updateAsDrawnFrame } from '../../testing/drawnFrame';
import { settleLoads } from '../../testing/settleLoads';
import { expectBoundsWhereDrawn, worldPosition } from './glbGraph.testkit';

import '../../nodes/index';
import '../../../nodes/node/index';
import '../../../nodes/base/node3d/index';
import '../../../nodes/3d/meshinstance3d/index';
import '../../../nodes/3d/remotetransform3d/index';

const FILE = 'res://model.glb';

/** 30 degrees about Z. */
const Z30 = [0, 0, 0.25881904510252074, 0.9659258262890683];
const Y90 = [0, Math.SQRT1_2, 0, Math.SQRT1_2];

/** `Body` at x 1.5 holds `Child` at y 1. `Posed` and `Turned` hold a node each. */
const PLAIN = nodesGlb(
  [
    { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
    { name: 'Child', mesh: 0, translation: [0, 1, 0] },
    { name: 'Posed', mesh: 0, translation: [1.5, 0, 0], rotation: Z30, scale: [2, 3, 4], children: [3] },
    { name: 'PosedKid', translation: [0, 1, 0] },
    { name: 'Turned', translation: [1, 2, 3], rotation: Y90, scale: [2, 2, 2], children: [5] },
    { name: 'TurnedKid', translation: [0, 1, 0] },
    { name: 'Lens', camera: 0, translation: [0, 1, 4] },
  ],
  { cameras: [{ type: 'perspective', perspective: { yfov: 0.7, znear: 0.1, zfar: 50 } }] }
);

/** `Armature` at y 0.5 holds the joint `Hip` at y 1, which holds `Held`, and the skinned mesh `Skinned`. */
const RIG = nodesGlb(
  [
    { name: 'Armature', translation: [0, 0.5, 0], children: [1, 4] },
    { name: 'Hip', translation: [0, 1, 0], children: [2] },
    { name: 'Held', mesh: 0, translation: [0.25, 0, 0], scale: [2, 2, 2], children: [3] },
    { name: 'HeldKid', translation: [0, 0.5, 0] },
    { name: 'Skinned', mesh: 0, skin: 0 },
  ],
  { skins: [{ joints: [1] }] }
);

const SKELETON = 'Model/Armature/Skeleton3D';
const BODY = `${SKELETON}/Body`;

const sceneText = (nodes: string) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${nodes}`;

/** The scene `text` with its GLB at x 10. */
const atTen = (text: string) =>
  text.replace('instance=ExtResource("1")]', '$&\ntransform = ' + translated(10, 0, 0));

const relay = (
  transform: string,
  target = 'Model/Body',
  lines = ''
) => `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = ${transform}
remote_path = NodePath("../${target}")
${lines}`;

function graphOf(text: string) {
  const { sceneGraph, error } = parseTscnContent(text, 'res://main.tscn');
  if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
  return sceneGraph;
}

async function mount(
  nodes: string,
  data = PLAIN,
  rootScale?: Parameters<typeof applyRootScale>[1],
  place = (text: string) => text
) {
  const fake = createFakeResourceLoader();
  const glb = await createGLBMesh(data, NO_SIDECAR);
  if (rootScale) applyRootScale(glb, rootScale);
  seedGlbInstance(fake, FILE, glb);
  let objects: SelectionContextValue['nodeObjectMap'];
  const Probe = () => {
    objects = useSelection().nodeObjectMap;
    return null;
  };
  const element = (text: string) => (
    <DispatchedScene
      sceneGraph={graphOf(place(sceneText(text)))}
      loader={fake.loader}
      around={(children) => (
        <>
          <Probe />
          {children}
        </>
      )}
    />
  );
  const renderer = await ReactThreeTestRenderer.create(element(nodes));
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  const root = renderer.scene.instance;
  const objectOf = (path: string) => {
    // An added node registers its wrapper, which stands outside the node's own transform.
    const object = trackTargetFinder(objects)('Root/' + path) ?? objects.get('Root/' + path);
    if (!object) throw new Error(`expected an object at Root/${path}, got none`);
    return object;
  };
  return {
    objectOf,
    /** The matrix Godot gives the node at `path`, by rows: the basis, then the origin. */
    globalOf(path: string) {
      updateAsDrawnFrame(root);
      const e = godotMatrixWorld(objectOf(path), new THREE.Matrix4()).elements;
      return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10], e[12], e[13], e[14]].map(
        (value) => Math.round(value! * 1e5) / 1e5 + 0
      );
    },
    async edit(text: string) {
      await ReactThreeTestRenderer.act(async () => renderer.update(element(text)));
      await settleLoads();
    },
  };
}

const at = (x: number, y: number, z: number, size = 1) => [size, 0, 0, 0, size, 0, 0, 0, size, x, y, z];
const TURNED = 'Transform3D(0, 0, 1, 0, 1, 0, -1, 0, 0, 0, 7, 0)';
const TURNED_DOUBLE = 'Transform3D(0, 0, 2, 0, 2, 0, -2, 0, 0, 0, 7, 0)';
const y7 = translated(0, 7, 0);
const Z45 = 'Transform3D(0.7071068, -0.7071068, 0, 0.7071068, 0.7071068, 0, 0, 0, 1, 0, 7, 0)';
/** What gives {@link Z45} below a parent of scale (1, 3, 1). */
const SHEARED = 'Transform3D(0.7071068, -0.7071068, 0, 0.2357023, 0.2357023, 0, 0, 0, 1, 0, 2, 0)';

// Each expected value is measured in Godot 4.6.3.
describe('a relay on a node of an instanced GLB', () => {
  it('moves a GLB mesh node to its relay', async () => {
    const { globalOf } = await mount(relay(y7));
    expect(globalOf('Model/Body')).toEqual(at(0, 7, 0));
    expect(globalOf('Model/Body/Child')).toEqual(at(0, 8, 0));
  });

  it.each([
    ['a camera', 'Lens', y7, '', at(0, 7, 0)],
    ['no position', 'Body', TURNED, 'update_position = false', [0, 0, 1, 0, 1, 0, -1, 0, 0, 1.5, 0, 0]],
    [
      'no position on a scaled node',
      'Posed',
      TURNED,
      'update_position = false',
      [0, 0, 1, 0, 1, 0, -1, 0, 0, 1.5, 0, 0],
    ],
    ['no scale', 'Posed', TURNED_DOUBLE, 'update_scale = false', [0, 0, 4, 0, 3, 0, -2, 0, 0, 0, 7, 0]],
    ['the local coordinates', 'Body', y7, 'use_global_coordinates = false', at(1.5, 0, 0)],
    ['a target below a turned node', 'Turned/TurnedKid', y7, '', at(0, 7, 0)],
    [
      'a sheared local',
      'Posed/PosedKid',
      Z45,
      '',
      [0.70711, -0.70711, 0, 0.70711, 0.70711, 0, 0, 0, 1, 0, 7, 0],
    ],
  ])('gives the target the pushed parts with %s', async (_, target, transform, lines, expected) => {
    const { globalOf } = await mount(relay(transform, 'Model/' + target, lines));
    expect(globalOf('Model/' + target)).toEqual(expected);
  });

  it('carries a node the scene adds below the target', async () => {
    const deep = `[node name="Deep" type="Node3D" parent="Model/Body"]\ntransform = ${translated(0, 0, 2)}`;
    const { globalOf } = await mount(`${deep}\n${relay(TURNED_DOUBLE)}`);
    expect(globalOf('Model/Body/Deep')).toEqual([0, 0, 2, 0, 2, 0, -2, 0, 0, 4, 7, 0]);
  });

  it.each([
    ['on', true, 9],
    ['off', false, 8],
  ])('keeps the target at its relay with a root scale and apply_root_scale %s', async (_, bake, childY) => {
    const { globalOf } = await mount(relay(y7), PLAIN, { scale: 2, bake });
    expect(globalOf('Model/Body').slice(9)).toEqual([0, 7, 0]);
    expect(globalOf('Model/Body/Child').slice(9)).toEqual([0, childY, 0]);
  });
});

describe('a relay on a node of an instanced rig', () => {
  it.each([
    ['below a bone', `${SKELETON}/Hip/Held`, `${SKELETON}/Hip/Held/HeldKid`, 7.5],
    ['a skinned mesh', `${SKELETON}/Skinned`, `${SKELETON}/Hip`, 1.5],
    ['the Skeleton3D', SKELETON, `${SKELETON}/Hip`, 8],
    ['the armature', 'Model/Armature', `${SKELETON}/Hip`, 8],
    ['an attachment', `${SKELETON}/Hip`, `${SKELETON}/Hip/Held`, 7],
  ])('moves %s', async (_, target, follower, followerY) => {
    const { globalOf } = await mount(relay(y7, target), RIG);
    expect(globalOf(target)).toEqual(at(0, 7, 0));
    expect(globalOf(follower)[10]).toBe(followerY);
  });

  it.each([true, false])(
    'keeps each target at its relay with a root scale and apply_root_scale %s',
    async (bake) => {
      for (const target of [`${SKELETON}/Hip/Held`, `${SKELETON}/Skinned`, SKELETON]) {
        const { globalOf } = await mount(relay(y7, target), RIG, { scale: 2, bake });
        expect(globalOf(target).slice(9), target).toEqual([0, 7, 0]);
      }
    }
  );
});

describe('a relay and a heading on one node', () => {
  const heading = (transform: string) => `[node name="Body" parent="Model"]\ntransform = ${transform}\n`;
  const DOUBLE_Y4 = 'Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 4, 0)';
  it.each([
    ['nothing', y7, '', at(0, 7, 0)],
    ['the position', TURNED, 'update_position = false', [0, 0, 1, 0, 1, 0, -1, 0, 0, 0, 4, 0]],
    ['the scale', TURNED, 'update_scale = false', [0, 0, 2, 0, 2, 0, -2, 0, 0, 0, 7, 0]],
  ])('keeps %s of the heading', async (_, transform, lines, expected) => {
    const { globalOf } = await mount(heading(DOUBLE_Y4) + relay(transform, 'Model/Body', lines));
    expect(globalOf('Model/Body')).toEqual(expected);
  });

  it.each([
    ['a relay', relay(y7), '', at(1.5, 0, 0)],
    ['a relay over a heading', heading(DOUBLE_Y4) + relay(y7), heading(DOUBLE_Y4), at(0, 4, 0, 2)],
    ['a heading', heading(DOUBLE_Y4), '', at(1.5, 0, 0)],
  ])('gives the node back when an edit takes %s away', async (_, before, after, expected) => {
    const { globalOf, edit } = await mount(before);
    expect(globalOf('Model/Body')).not.toEqual(expected);
    await edit(after);
    expect(globalOf('Model/Body')).toEqual(expected);
  });

  it('gives a turned and scaled node back its import pose', async () => {
    const { globalOf, edit } = await mount('');
    const before = globalOf('Model/Posed');
    await edit(relay(y7, 'Model/Posed'));
    expect(globalOf('Model/Posed')).toEqual(at(0, 7, 0));
    await edit('');
    expect(globalOf('Model/Posed')).toEqual(before);
  });

  it('gives a skinned mesh back its place below the skeleton', async () => {
    const path = 'Model/Armature/Skeleton3D/Body';
    const { globalOf, edit } = await mount(relay(y7, path), skinnedRigGlb([0, 0.5, 0]));
    expect(globalOf(path)).toEqual(at(0, 7, 0));
    await edit('');
    expect(globalOf(path)).toEqual(at(0, 0.5, 0));
  });
});

/** Where each surface of `mesh` draws the vertex at the origin of the mesh. */
const verticesOf = (mesh: THREE.Object3D) =>
  meshInstanceSurfaces(mesh).map((surface) =>
    (surface as unknown as THREE.SkinnedMesh)
      .getVertexPosition(0, new THREE.Vector3())
      .applyMatrix4(surface.matrixWorld)
      .toArray()
      .map((value) => Math.round(value * 1e5) / 1e5 + 0)
  );

describe.each([1, 2])('a skinned mesh of %d surfaces in a GLB', (primitives) => {
  const ARMED = {
    path: 'Model/Armature/Skeleton3D/Body',
    data: skinnedRigGlb([0, 0.5, 0], { primitives }),
  };
  const BARE = {
    path: 'Model/Skeleton3D/Body',
    data: skinnedRigGlb([0, 0, 0], { isBare: true, primitives }),
  };
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
  const heading = (path: string, lines: string) =>
    `[node name="Body" parent="${parentOf(path)}"]\n${lines}\n`;

  it.each([
    ['a relay', (path: string) => relay(y7, path), 0],
    ['a heading', (path: string) => heading(path, `transform = ${y7}`), 10],
    ['top_level', (path: string) => heading(path, `transform = ${y7}\ntop_level = true`), 0],
  ])('takes the place %s gives it below a Skeleton3D at the root of a baked import', async (_, place, x) => {
    const { globalOf } = await mount(place(BARE.path), BARE.data, { scale: 2, bake: true }, atTen);
    expect(globalOf(BARE.path)).toEqual(at(x, 7, 0));
  });

  it.each([
    ['a relay', (path: string) => relay(y7, path), [0, 6.5, 0]],
    ['a heading', (path: string) => heading(path, `transform = ${y7}`), [0, 7, 0]],
  ])('draws each surface where %s puts it', async (_, place, vertex) => {
    const { objectOf, globalOf, edit } = await mount(place(ARMED.path), ARMED.data);
    globalOf(ARMED.path);
    expect(verticesOf(objectOf(ARMED.path))).toEqual(Array(primitives).fill(vertex));
    await edit('');
    globalOf(ARMED.path);
    expect(verticesOf(objectOf(ARMED.path))).toEqual(Array(primitives).fill([0, 0, 0]));
  });

  it('leaves the child its glTF holds, which stands below the armature', async () => {
    const withCap = skinnedRigGlb([0, 0.5, 0], { bodyChild: true, primitives });
    const { objectOf, globalOf } = await mount(relay(y7, ARMED.path), withCap);
    expect(globalOf('Model/Armature/Body/Cap')).toEqual(at(0, 0.5, 0));
    expect(globalOf(ARMED.path)).toEqual(at(0, 7, 0));
    expect(verticesOf(objectOf(ARMED.path))).toEqual(Array(primitives).fill([0, 6.5, 0]));
  });

  it.each([1, 2])('carries a node the scene adds below it at a root scale of %d', async (scale) => {
    for (const { path, data } of [ARMED, BARE]) {
      const kid = `[node name="Kid" type="Node3D" parent="${path}"]\ntransform = ${translated(0, 0, 2)}\n`;
      const { globalOf, edit } = await mount(kid, data, { scale, bake: true });
      expect(globalOf(`${path}/Kid`), path).toEqual(at(0, path === ARMED.path ? 0.5 * scale : 0, 2));
      await edit(kid + relay(y7, path));
      expect(globalOf(`${path}/Kid`), path).toEqual(at(0, 7, 2));
    }
  });

  it.each([
    ['a relay', (path: string) => relay(Z45, path)],
    ['a heading', (path: string) => heading(path, `transform = ${SHEARED}`)],
  ])('keeps the shear %s gives it', async (_, place) => {
    const { globalOf } = await mount(place(ARMED.path), ARMED.data, undefined, (text) =>
      text.replace(
        'instance=ExtResource("1")]',
        '$&\ntransform = Transform3D(1, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0)'
      )
    );
    expect(globalOf(ARMED.path).slice(0, 9)).toEqual([0.70711, -0.70711, 0, 0.70711, 0.70711, 0, 0, 0, 1]);
  });
});

describe('a top_level node of a GLB at x 10', () => {
  const TOP_LEVEL = `[node name="Body" parent="Model"]
top_level = true
`;
  it('stands at its own transform in the world, and carries its child', async () => {
    const { globalOf, edit } = await mount(TOP_LEVEL, PLAIN, undefined, atTen);
    expect(globalOf('Model/Body')).toEqual(at(1.5, 0, 0));
    expect(globalOf('Model/Body/Child')).toEqual(at(1.5, 1, 0));
    await edit('');
    expect(globalOf('Model/Body')).toEqual(at(11.5, 0, 0));
  });

  it('stands at its relay', async () => {
    const { globalOf } = await mount(TOP_LEVEL + relay(y7), PLAIN, undefined, atTen);
    expect(globalOf('Model/Body')).toEqual(at(0, 7, 0));
    expect(globalOf('Model/Body/Child')).toEqual(at(0, 8, 0));
  });

  it.each([
    ['Body', [3, 0, 0]],
    ['Child', [0, 2, 0]],
  ])('keeps the size of %s under a baked root scale', async (name, origin) => {
    const path = name === 'Body' ? 'Model/Body' : 'Model/Body/Child';
    const heading = `[node name="${name}" parent="${path.slice(0, path.lastIndexOf('/'))}"]\ntop_level = true`;
    const { globalOf } = await mount(heading, PLAIN, { scale: 2, bake: true }, atTen);
    expect(globalOf(path)).toEqual([2, 0, 0, 0, 2, 0, 0, 0, 2, ...origin]);
  });

  const RIG_NODES = [
    ['Model/Armature', at(0, 0.5, 0), `${SKELETON}/Skinned`, at(0, 0.5, 0)],
    [SKELETON, at(0, 0, 0), `${SKELETON}/Hip`, at(0, 1, 0)],
    [`${SKELETON}/Hip`, at(0, 1, 0), `${SKELETON}/Hip/Held`, at(0.25, 1, 0, 2)],
    [`${SKELETON}/Hip/Held`, at(0.25, 0, 0, 2), `${SKELETON}/Hip/Held/HeldKid`, at(0.25, 1, 0, 2)],
    [`${SKELETON}/Skinned`, at(0, 0, 0), `${SKELETON}/Hip`, at(10, 1.5, 0)],
  ] as const;
  const topLevel = (path: string) =>
    `[node name="${path.split('/').at(-1)}" parent="${path.slice(0, path.lastIndexOf('/'))}"]\ntop_level = true`;

  it.each(RIG_NODES)('stands %s of a rig at its own transform', async (path, own, other, below) => {
    const { globalOf, edit } = await mount(topLevel(path), RIG, undefined, atTen);
    expect(globalOf(path)).toEqual(own);
    expect(globalOf(other)).toEqual(below);
    await edit('');
    const back = globalOf(path);
    await edit('[node name="Late" type="Node3D" parent="."]');
    expect(globalOf(path)).toEqual(back);
    expect(back[9]).toBeGreaterThanOrEqual(10);
  });

  describe('on the mesh of a node between two joints', () => {
    /** Godot makes `Mid` a bone too, with an attachment that holds the mesh. */
    const BETWEEN = nodesGlb(
      [
        { name: 'Hip', children: [1] },
        { name: 'Mid', mesh: 0, translation: [0.25, 1.5, 0], children: [2] },
        { name: 'Tip', translation: [0, 1, 0] },
      ],
      { skins: [{ joints: [0, 2] }] }
    );
    const ATTACHMENT = 'Model/Skeleton3D/Mid';
    const heading = `[node name="Mid" parent="${ATTACHMENT}"]
transform = ${translated(0, 0, 5)}
top_level = true
`;

    it('keeps the mesh in the world when its attachment moves', async () => {
      const { globalOf, edit } = await mount(heading + relay(y7, ATTACHMENT), BETWEEN, undefined, atTen);
      expect(globalOf(`${ATTACHMENT}/Mid`)).toEqual(at(0, 0, 5));
      await edit(heading + relay(translated(0, 8, 0), ATTACHMENT));
      expect(globalOf(`${ATTACHMENT}/Mid`)).toEqual(at(0, 0, 5));
    });

    it('gives the mesh back to an attachment that moved in between', async () => {
      const { globalOf, edit } = await mount(heading, BETWEEN, undefined, atTen);
      await edit(heading + relay(y7, ATTACHMENT));
      await edit(relay(y7, ATTACHMENT));
      expect(globalOf(`${ATTACHMENT}/Mid`)).toEqual(at(0, 7, 0));
    });
  });

  it.each([1, 2])('carries a node below a skinned mesh in the world at a root scale of %d', async (scale) => {
    const path = `${SKELETON}/Body`;
    const kid = `[node name="Kid" type="Node3D" parent="${path}"]\ntransform = ${translated(0, 0, 2)}\n`;
    const glb = skinnedRigGlb([0, 0.5, 0]);
    const { globalOf } = await mount(kid + topLevel(path), glb, { scale, bake: true }, atTen);
    expect(globalOf(`${path}/Kid`)).toEqual(at(0, 0, 2));
  });

  it.each([1, 2])('draws a skinned mesh in world space at a root scale of %d', async (scale) => {
    const path = `${SKELETON}/Body`;
    const glb = skinnedRigGlb([0, 0.5, 0]);
    const { objectOf, globalOf, edit } = await mount(topLevel(path), glb, { scale, bake: true }, atTen);
    expect(globalOf(path).slice(9)).toEqual([0, 0, 0]);
    // The skin binds Hip half a unit up, where only the transform of Armature puts it.
    expect(verticesOf(objectOf(path))).toEqual([[0, -0.5 * scale, 0]]);
    await edit('');
    expect(globalOf(path).slice(9)).toEqual([10, 0.5 * scale, 0]);
    expect(verticesOf(objectOf(path))).toEqual([[10, 0, 0]]);
  });
});

describe('a skinned mesh on the root joint of its skeleton', () => {
  const rooted = nodesGlb(
    [
      { name: 'Hip', mesh: 0, skin: 0, translation: [0, 1, 0], children: [1] },
      { name: 'Knee', translation: [0, 2, 0], children: [2] },
      { name: 'Held', translation: [0, 0, 0.5] },
    ],
    { skins: [{ joints: [0, 1] }] }
  );

  it.each([1, 2])('gives the Skeleton3D its transform at a root scale of %d', async (scale) => {
    const { globalOf } = await mount('', rooted, { scale, bake: true });
    expect(globalOf('Model/Skeleton3D')).toEqual(at(0, scale, 0));
    expect(globalOf('Model/Skeleton3D/Knee/Held').slice(9)).toEqual([0, 4 * scale, 0.5 * scale]);
  });

  it('stands at its relay, and gives the import pose back', async () => {
    const { globalOf, edit } = await mount(relay(y7, 'Model/Skeleton3D'), rooted);
    expect(globalOf('Model/Skeleton3D/Knee/Held')).toEqual(at(0, 10, 0.5));
    await edit('');
    expect(globalOf('Model/Skeleton3D/Knee/Held')).toEqual(at(0, 4, 0.5));
  });
});

it.each(['Model', 'Model/Armature'])('bounds a skinned mesh where a relay on %s puts it', async (path) => {
  const { objectOf, globalOf, edit } = await mount('', skinnedRigGlb([0, 0.5, 0]));
  const mesh = objectOf(BODY) as THREE.SkinnedMesh;
  const atRest = globalOf(BODY);
  mesh.computeBoundingSphere();
  await edit(relay(y7, path));
  expect(globalOf(BODY)).not.toEqual(atRest);
  expectBoundsWhereDrawn(mesh);
});

it('bounds the overlay of a skinned mesh where a relay puts the mesh', async () => {
  const tinted = `[node name="Body" parent="Model/Armature/Skeleton3D"]\nmaterial_overlay = SubResource("Tint")\n`;
  const { objectOf, globalOf, edit } = await mount(tinted, skinnedRigGlb([0, 0.5, 0]), undefined, (text) =>
    text.replace('[node name="Root"', '[sub_resource type="StandardMaterial3D" id="Tint"]\n$&')
  );
  const overlay = objectOf(BODY).children.find((child) => 'isSkinnedMesh' in child) as THREE.SkinnedMesh;
  const atRest = globalOf(BODY);
  overlay.computeBoundingSphere();
  await edit(tinted + relay(y7, 'Model/Armature'));
  expect(overlay.parent).toBe(objectOf(BODY));
  expect(globalOf(BODY)).not.toEqual(atRest);
  expectBoundsWhereDrawn(overlay);
});

it('writes no node of a scene that an edit leaves still', async () => {
  const { objectOf, edit } = await mount(relay(y7));
  const body = objectOf('Model/Body');
  body.position.x = 3;
  await edit(relay(y7) + '\n[node name="Other" type="Node3D" parent="."]');
  expect(body.position.x).toBe(3);
});

describe('a relay that rides an animated bone', () => {
  const rider = (target: string) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[sub_resource type="Animation" id="Move"]
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Rig:Pivot")
tracks/0/keys = PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 8, 0, 0)
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Pivot"
bones/1/name = "Held"
[node name="Hand" type="BoneAttachment3D" parent="Rig"]
bone_name = "Pivot"
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Rig/Hand"]
transform = ${y7}
remote_path = NodePath("../../../${target}")
[node name="Push" type="BoneAttachment3D" parent="Rig"]
bone_name = "Held"
bone_idx = 1
override_pose = true
[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}`;

  async function mountRider(
    target: string,
    rootScale?: Parameters<typeof applyRootScale>[1],
    data: ArrayBuffer = PLAIN
  ) {
    const glb = await createGLBMesh(data, NO_SIDECAR);
    if (rootScale) applyRootScale(glb, rootScale);
    const { renderer } = await mountWithPlayer(rider(target), 'Root/Player', {
      seed: (fake) => seedGlbInstance(fake, FILE, glb),
    });
    await settleLoads();
    return {
      originOf(name: string) {
        const root = sceneRoot(renderer);
        updateAsDrawnFrame(root);
        return worldPosition(root, name);
      },
      /** Two frames, since the playback pushes a relay on the frame after its bone moves. */
      advance: (delta: number) =>
        ReactThreeTestRenderer.act(async () => {
          await renderer.advanceFrames(1, delta);
          await renderer.advanceFrames(1, 0);
        }),
    };
  }

  it('moves its GLB node with the bone on each frame, and gives it back when the clip stops', async () => {
    const { originOf, advance } = await mountRider('Model/Body');
    expect(originOf('Body')).toEqual([0, 7, 0]);
    await play();
    await advance(0.25);
    expect(originOf('Body')).toEqual([2, 7, 0]);
    expect(originOf('Child')).toEqual([2, 8, 0]);
    await advance(0.25);
    expect(originOf('Body')).toEqual([4, 7, 0]);
    await stop();
    await advance(0);
    expect(originOf('Body')).toEqual([0, 7, 0]);
  });

  it.each([
    ['Model/Body', 'Body'],
    ['Model/Body/Child', 'Child'],
  ])('moves %s of a GLB with a baked root scale to the relay', async (target, name) => {
    const { originOf, advance } = await mountRider(target, { scale: 2, bake: true });
    await play();
    await advance(0.25);
    expect(originOf(name)).toEqual([2, 7, 0]);
    await stop();
    await advance(0);
    expect(originOf(name)).toEqual([0, 7, 0]);
  });

  it.each([
    ['', undefined, 0.25],
    [' of a GLB with a baked root scale', { scale: 2, bake: true }, 0.5],
  ])('moves a BoneAttachment3D%s with what hangs on it', async (_, rootScale, offset) => {
    const { originOf, advance } = await mountRider(`${SKELETON}/Hip`, rootScale, RIG);
    expect(originOf('Held')).toEqual([offset, 7, 0]);
    await play();
    await advance(0.25);
    expect(originOf('Held')).toEqual([2 + offset, 7, 0]);
    await stop();
    await advance(0);
    expect(originOf('Held')).toEqual([offset, 7, 0]);
  });

  it.each([
    ['Model/Body', 'Body', PLAIN, 2],
    [`${SKELETON}/Hip`, 'Held', RIG, 2.25],
  ])(
    'keeps %s where a paused clip holds it when a host writes to the GLB root',
    async (target, name, data, x) => {
      const { root, call, set, renderer } = await mountRuntimePlayers(rider(target), { [FILE]: data });
      await settleLoads();
      const originAfter = async (delta: number) => {
        await ReactThreeTestRenderer.act(async () => {
          await renderer.advanceFrames(1, delta);
          await renderer.advanceFrames(1, 0);
        });
        updateAsDrawnFrame(root);
        return worldPosition(root, name);
      };
      await call('Player', 'play', 'move');
      await originAfter(0);
      expect(await originAfter(0.25)).toEqual([x, 7, 0]);
      await call('Player', 'pause');
      await originAfter(0);
      await set('Model', 'visible', false);
      expect(await originAfter(0)).toEqual([x, 7, 0]);
    }
  );
});
