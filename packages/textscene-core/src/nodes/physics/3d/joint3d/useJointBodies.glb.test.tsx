import { describe, it, onTestFinished } from 'vitest';
import type { Object3D } from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { translated } from '../../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../../resources/formats/glb/rootScale';
import { nodesGlb } from '../../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../../resources/formats/glb/testing/skinnedRigGlb';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { seedGlbInstance } from '../../../../resources/testing/seedGlbInstance';
import { nodeNameOf, parentPathOf } from '../../../../utils/nodePath';
import { FULL_CIRCLE_LIMITS, hingeBodySegments } from './jointGizmoDrawer';
import { drawnLines, mountJointScene, nodeText } from './jointScene.testkit';
import { expectClose, unrotatedAt } from './jointVertices.testkit';

const FILE = 'res://model.glb';
const HEADER = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
`;
const JOINT = { x: 1, y: 2, z: 3 };

/** `Armature` at y 0.5 holds the joint `Hip` at y 1, which holds `Held`. */
const RIG = nodesGlb(
  [
    { name: 'Armature', translation: [0, 0.5, 0], children: [1, 3] },
    { name: 'Hip', translation: [0, 1, 0], children: [2] },
    { name: 'Held', mesh: 0, translation: [0.25, 0, 0], scale: [2, 2, 2] },
    { name: 'Body', mesh: 0, skin: 0 },
  ],
  { skins: [{ joints: [1] }] }
);
const HELD = 'Model/Armature/Skeleton3D/Hip/Held';

/** `Armature` at y 0.5 holds the skinned mesh `Body`. */
const SKINNED = skinnedRigGlb([0, 0.5, 0]);
const BODY = 'Model/Armature/Skeleton3D/Body';

const AT_TEN = `transform = ${translated(10, 0, 0)}\n`;
const headingOf = (path: string, lines: string) =>
  `[node name="${nodeNameOf(path)}" parent="${parentPathOf(path)}"]\n${lines}\n`;
const topLevel = (path: string) => AT_TEN + headingOf(path, 'top_level = true');

/** Mounts `glb` with `lines` below the heading of `Model`, and a HingeJoint3D whose body A is at `path`. */
async function mountHinge(glb: ArrayBuffer, path: string, lines: string, bakedScale = 1) {
  const fake = createFakeResourceLoader();
  const model = await createGLBMesh(glb, NO_SIDECAR);
  applyRootScale(model, { scale: bakedScale, bake: true });
  seedGlbInstance(fake, FILE, model);
  const joint = nodeText('Joint', 'HingeJoint3D', '.', {
    transform: translated(JOINT.x, JOINT.y, JOINT.z),
    node_a: `NodePath("../${path}")`,
  });
  const renderer = await mountJointScene({ loader: fake.loader, header: HEADER + lines, nodes: [joint] });
  onTestFinished(() => renderer.unmount());
  return renderer;
}

/** Expects the circle of body A to turn to a body that stands at `origin`. */
function expectCircleToward(
  renderer: Awaited<ReturnType<typeof mountHinge>>,
  [x, y, z]: readonly [number, number, number]
) {
  const { lower, upper } = FULL_CIRCLE_LIMITS;
  const circle = hingeBodySegments(unrotatedAt(JOINT), unrotatedAt({ x, y, z }), 'bodyA', lower, upper);
  expectClose(drawnLines(renderer)[1]!.positions, [...circle]);
}

// Each origin is measured in Godot 4.6.3.
describe('a joint whose body is a node of an instanced GLB', () => {
  it.each([
    ['a node', RIG, HELD, AT_TEN, [10.25, 1.5, 0]],
    ['a top_level node', RIG, HELD, topLevel(HELD), [0.25, 0, 0]],
    ['a node below a top_level node', RIG, HELD, topLevel(parentPathOf(HELD)!), [0.25, 1, 0]],
    ['a skinned mesh', SKINNED, BODY, AT_TEN, [10, 0.5, 0]],
    ['a skinned mesh of a top_level node', SKINNED, BODY, topLevel('Model/Armature'), [0, 0.5, 0]],
    [
      'a top_level skinned mesh',
      SKINNED,
      BODY,
      `${topLevel(BODY)}transform = ${translated(0, 3, 0)}\n`,
      [0, 3, 0],
    ],
    [
      'the node a skinned mesh leaves for its children',
      skinnedRigGlb([0, 0.5, 0], { bodyChild: true }),
      'Model/Armature/Body',
      AT_TEN + headingOf('Model/Armature/Body', `transform = ${translated(0, 3, 0)}`),
      [10, 3.5, 0],
    ],
    [
      'a GLB root that keeps the transform of the import',
      nodesGlb([{ name: 'Base', translation: [5, 0, 0] }], { extensionsUsed: ['GODOT_single_root'] }),
      'Model',
      '',
      [5, 0, 0],
    ],
  ] as const)('turns to %s', async (_, glb, path, lines, origin) => {
    expectCircleToward(await mountHinge(glb, path, lines), origin);
  });

  it.each([
    ['a node', RIG, HELD, AT_TEN, [10.5, 3, 0]],
    ['a top_level node', RIG, HELD, topLevel(HELD), [0.5, 0, 0]],
    ['a skinned mesh', SKINNED, BODY, AT_TEN, [10, 1, 0]],
  ] as const)('turns to %s under a baked root scale', async (_, glb, path, lines, origin) => {
    expectCircleToward(await mountHinge(glb, path, lines, 2), origin);
  });

  it('follows a skinned mesh when its instance moves', async () => {
    const renderer = await mountHinge(SKINNED, BODY, AT_TEN);
    const root = renderer.scene.instance as unknown as Object3D;
    root.getObjectByName('Model')!.position.set(-20, 0, 0);
    await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.016));
    expectCircleToward(renderer, [-20, 0.5, 0]);
  });
});
