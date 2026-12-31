import { seedGlbInstance } from '../../../../resources/testing/seedGlbInstance';
import { skeletonGlb } from '../../../../r3f/internal/glb-scene-root/rigScene.testkit';
import { ragdollBytes } from '../../../../resources/testing/ragdollDemo';
import { realGlobalTransform3D, transform3DToMatrix } from '../../../../r3f/nodeTreeTransforms';
import { type LineBasicMaterial, type LineSegments, type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import {
  describeGizmoToggle,
  describeInstantiatedGizmo,
  type GizmoNodeCase,
} from '../../../../r3f/testing/gizmoContract';
import { drawnLines, mountJointScene, nodeText } from '../joint3d/jointScene.testkit';
import { EXPECTED_PART_COLOURS, expectClose, vertex } from '../joint3d/jointVertices.testkit';
import { createGLBMesh } from '../../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../../resources/formats/glb/testing/noSidecar';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import type { TestRenderer } from '../../../../r3f/testing/GizmoScene';
import { instanceAs } from '../../../3d/testing/reactThreeTestInstance';
import { drawSkeleton } from '../../../../shaders/pipeline/drawable';
import './index';
import '../../../3d/skeleton3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index';

const fixture = readFixture('unit-physical-bone-3d-joint.tscn').replace(
  /\[node name="WorldEnvironment".*\n.*\n/,
  ''
);
const nodePath = 'Root/Skeleton/Simulator/lower';
const lower = 'bone_name = "lower"';
const joint = 'joint_type = 2';

/** `renderer` without the bone gizmo of the skeleton, whose lines are no part of a joint. */
function withoutBones(renderer: TestRenderer): TestRenderer {
  const { scene } = renderer;
  const findAllByType: typeof scene.findAllByType = (type) =>
    scene.findAllByType(type).filter((node) => drawSkeleton(instanceAs<LineSegments>(node)) === null);
  return { ...renderer, scene: Object.assign(Object.create(scene) as typeof scene, { findAllByType }) };
}

const gizmo: GizmoNodeCase = {
  nodePath,
  drawnFor: 'every-node',
  mount: async ({ selectedPath, showGizmos, instantiated }) =>
    withoutBones(
      await mountJointScene(
        instantiated
          ? {
              header:
                '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://rig.tscn" id="1"]\n[node name="Host" type="Node3D"]\n',
              nodes: ['[node name="Root" parent="." instance=ExtResource("1")]\n'],
              files: { 'res://rig.tscn': fixture },
              selectedPath: selectedPath && 'Host/' + selectedPath,
              showGizmos,
            }
          : { header: fixture, nodes: [], selectedPath, showGizmos }
      )
    ),
};

describeGizmoToggle('<PhysicalBone3D>', gizmo);
describeInstantiatedGizmo('<PhysicalBone3D>', gizmo);

async function lines(header: string) {
  return drawnLines(withoutBones(await mountJointScene({ header, nodes: [], selectedPath: nodePath })));
}

async function points(text: string) {
  const drawn = await lines(text);
  expect(drawn).toHaveLength(1);
  return drawn[0]!.positions;
}

function withType(type: number, limits = '') {
  return fixture
    .replace(/^joint_constraints\/.*$/gm, '')
    .replace(joint, 'joint_type = ' + type + '\n' + limits);
}

function namedObject(root: Object3D, name: string): Object3D {
  const object = root.getObjectByName(name);
  if (!object) throw new Error(`Expected a mounted object named "${name}"`);
  return object;
}

function jointLine(body: Object3D) {
  const lines = body.getObjectsByProperty('type', 'LineSegments');
  expect(lines, `Joint lines on ${body.name}`).toHaveLength(1);
  return lines[0] as LineSegments;
}

describe('PhysicalBone3D joint segments', () => {
  // physics_bone_3d_gizmo_plugin.cpp:79-160, joint_3d_gizmo_plugin.cpp:462-723
  it('draws both cones in one joint-coloured list at the inverse body offset', async () => {
    const drawn = await lines(fixture);
    expect(drawn).toHaveLength(1);
    const { color, opacity, positions } = drawn[0]!;
    expect(color).toEqual(EXPECTED_PART_COLOURS.joint);
    expect(opacity).toBe(1);
    expect(positions).toHaveLength(118 * 2 * 3);
    expectClose(vertex(positions, 80), [-0.5, 0.25, -0.25]);
    expectClose(vertex(positions, 81), [0.316497, -0.158248, 0.158248]);
    expectClose(vertex(positions, 118 + 81), [-1.207107, 0.957107, -0.25]);
  });
  it('centres a pin on the joint and rotates it with the joint basis', async () => {
    const pin = withType(1);
    expect(await points(pin)).toEqual([
      -0.25, 0.25, -0.25, -0.75, 0.25, -0.25, -0.5, 0.5, -0.25, -0.5, 0, -0.25, -0.5, 0.25, 0, -0.5, 0.25,
      -0.5,
    ]);
    const rotated = pin.replace(lower, lower + '\njoint_rotation = Vector3(0,0,1.57079632679)');
    expectClose(vertex(await points(rotated), 0), [-0.5, 0.5, -0.25]);
  });
  it('uses the affine inverse even for a rotated body offset', async () => {
    const pin = withType(1).replace(
      'body_offset = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, -0.25',
      'body_offset = Transform3D(0, -1, 0, 1, 0, 0, 0, 0, 1, 0.5, -0.25'
    );
    expectClose(vertex(await points(pin), 0), [0.5, 0.5, -0.25]);
  });
  it('draws the hinge axis and two arcs from -60 to 60 degrees', async () => {
    const hinge = await points(
      withType(
        3,
        `joint_constraints/angular_limit_enabled = true
joint_constraints/angular_limit_lower = -60
joint_constraints/angular_limit_upper = 60`
      )
    );
    expect(hinge).toHaveLength(142 * 3);
    expectClose(vertex(hinge, 0), [-0.5, 0.25, 0.25]);
    expectClose(vertex(hinge, 2), [-0.485021, 0.000449, -0.25]);
  });
  it('draws slider travel, both squares and the two locked angular limits', async () => {
    const slider = await points(withType(4));
    expect(slider).toHaveLength(24 * 3);
    expectClose(vertex(slider, 2), [-1.5, 0.25, -0.25]);
    expectClose(vertex(slider, 3), [0.5, 0.25, -0.25]);
    expectClose(vertex(slider, 23), [0, 0.25, -0.25]);
  });
  it('draws X travel from -1 to 1 and keeps Y and Z locked', async () => {
    const six = await points(
      withType(5, 'joint_constraints/x/linear_limit_lower = -1\njoint_constraints/x/linear_limit_upper = 1')
    );
    expect(six).toHaveLength(66 * 3);
    expectClose(vertex(six, 0), [-1.5, 0.25, -0.25]);
    expectClose(vertex(six, 1), [0.5, 0.25, -0.25]);
  });
  it('turns the cone rim around the axis when an ancestor rotates world up', async () => {
    const rotated = fixture.replace(
      '[node name="Root" type="Node3D"]',
      '$&\ntransform = Transform3D(1,0,0,0,0,-1,0,1,0,0,0,0)'
    );
    const before = await points(fixture);
    const after = await points(rotated);
    expectClose(vertex(before, 81), vertex(after, 81));
    expect(vertex(before, 0)).not.toEqual(vertex(after, 0));
  });
  it('binds the first matching body even if the second owns the gizmo', async () => {
    // The lower bone stands at the origin, so this body seats at its offset (1, 0, 0).
    const duplicate = nodeText('first', 'PhysicalBone3D', 'Skeleton/Simulator', {
      bone_name: '"lower"',
      body_offset: 'Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)',
    });
    const cone = await points(fixture.replace('[node name="lower"', duplicate + '\n$&'));
    expectClose(vertex(cone, 81), [0.5, 0.25, -0.25]);
    expectClose(vertex(cone, 118 + 81), [-1.207107, 0.957107, -0.25]);
  });
  it('skips an unbound parent and supports the compatibility simulator', async () => {
    const middle = fixture.replace(
      'bones/1/name = "lower"',
      'bones/1/name = "mid"\nbones/1/parent = 0\nbones/2/name = "lower"\nbones/2/parent = 1'
    );
    expect(await points(middle)).toEqual(await points(fixture));
    expect(await points(fixture.replaceAll('Skeleton/Simulator', 'Skeleton'))).toEqual(await points(fixture));
  });
  it('draws an unselected pin only on the lower imported body', async () => {
    const fake = createFakeResourceLoader();
    const rig = nodesGlb(
      [
        { name: 'Armature', children: [1, 3] },
        { name: 'upper', children: [2] },
        { name: 'lower' },
        { name: 'Body', mesh: 0 },
      ],
      { skins: [{ joints: [1, 2] }] }
    );
    seedGlbInstance(fake, 'res://rig.glb', await createGLBMesh(rig, NO_SIDECAR));
    const parent = 'Rig/Armature/Skeleton3D';
    const renderer = await mountJointScene({
      loader: fake.loader,
      header: `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://rig.glb" id="1"]
[node name="Root" type="Node3D"]
[node name="Rig" parent="." instance=ExtResource("1")]
`,
      nodes: [
        nodeText('Simulator', 'PhysicalBoneSimulator3D', parent),
        nodeText('UpperBody', 'PhysicalBone3D', parent + '/Simulator', {
          bone_name: '"upper"',
          joint_type: '1',
        }),
        nodeText('LowerBody', 'PhysicalBone3D', parent + '/Simulator', {
          bone_name: '"lower"',
          joint_type: '1',
        }),
      ],
    });
    onTestFinished(() => renderer.unmount());
    const upper = namedObject(renderer.scene.instance, 'UpperBody');
    const lower = namedObject(renderer.scene.instance, 'LowerBody');
    expect(upper.getObjectsByProperty('type', 'LineSegments')).toHaveLength(0);
    const pin = jointLine(lower);
    expect((pin.material as LineBasicMaterial).opacity).toBe(0.3);
    expect(pin.geometry.getAttribute('position').array).toHaveLength(18);
  });
  it.each([
    ['no simulator', fixture.replace('type="PhysicalBoneSimulator3D"', 'type="Node3D"')],
    ['no skeleton', fixture.replace('type="Skeleton3D"', 'type="Node3D"')],
    ['unknown name', fixture.replace(lower, 'bone_name = "missing"')],
    ['root bone', fixture.replace(joint, '').replace('bone_name = "upper"', '$&\njoint_type = 1')],
    ['no joint', withType(0)],
    ['a refused name', fixture.replace('bones/0/name = "upper"', 'bones/0/name = "a:b"')],
    ['a different simulator', fixture.replace('parent="Skeleton/Simulator"]', 'parent="Skeleton"]')],
  ])('draws nothing with %s', async (_, text) => expect(await lines(text)).toEqual([]));
});

describe('PhysicalBone3D on imported bones', () => {
  const imported = readFixture('unit-physical-bone-3d-glb.tscn');

  async function mountSimulator(header = imported) {
    const fake = createFakeResourceLoader();
    seedGlbInstance(fake, 'res://meshes/unit-glb-skeleton-bones.glb', await skeletonGlb());
    const renderer = await mountJointScene({
      header,
      nodes: [],
      loader: fake.loader,
      selectedPath: 'Root/Model/Skeleton3D/Simulator/Sword',
    });
    onTestFinished(() => renderer.unmount());
    return namedObject(renderer.scene.instance, 'Simulator');
  }

  it('uses the joint colour at full opacity on the selected Sword', async () => {
    const simulator = await mountSimulator();
    const line = jointLine(namedObject(simulator, 'Sword'));
    const material = line.material as LineBasicMaterial;
    expect(material.color.toArray()).toEqual(EXPECTED_PART_COLOURS.joint);
    expect(material.opacity).toBe(1);
  });

  it('aims the selected Sword cones toward Sword and Hip', async () => {
    const simulator = await mountSimulator();
    const line = jointLine(namedObject(simulator, 'Sword'));
    const positions = line.geometry.getAttribute('position').array;
    expectClose(vertex(positions, 81), [-0.083333, 0.166667, 0.166667]);
    expectClose(vertex(positions, 118 + 81), [-0.457107, -1.207107, -0.5]);
  });

  function withPin(scene: string, bone: string) {
    const binding = `bone_name = "${bone}"`;
    expect(scene).toContain(binding);
    return scene.replace(binding, '$&\njoint_type = 1');
  }

  it('skips the Hip pin because there is no parent body', async () => {
    const simulator = await mountSimulator(withPin(imported, 'Hip'));
    const hip = namedObject(simulator, 'Hip');
    expect(hip.getObjectsByProperty('type', 'LineSegments')).toHaveLength(0);
  });

  it.each([
    ['unknown', 'bone_name = "missing"'],
    ['omitted', ''],
  ])('skips the imported Sword joint with an %s bone_name', async (_, binding) => {
    const simulator = await mountSimulator(imported.replace('bone_name = "Sword"', binding));
    const sword = namedObject(simulator, 'Sword');
    expect(sword.getObjectsByProperty('type', 'LineSegments')).toHaveLength(0);
  });

  describe('mannequin with a pelvis pin', () => {
    let root: Object3D;

    beforeAll(async () => {
      const scene = new TextDecoder().decode(ragdollBytes('characters/mannequiny_ragdoll.tscn'));
      const fake = createFakeResourceLoader();
      const model = await createGLBMesh(ragdollBytes('characters/mannequiny.glb'), NO_SIDECAR);
      seedGlbInstance(fake, 'res://characters/mannequiny.glb', model);
      const renderer = await mountJointScene({
        header: withPin(scene, 'pelvis'),
        nodes: [],
        loader: fake.loader,
      });
      root = renderer.scene.instance;
      return () => renderer.unmount();
    });

    it('skips the pelvis pin because there is no parent body', () => {
      const pelvis = namedObject(root, 'Physical Bone pelvis');
      expect(pelvis.getObjectsByProperty('type', 'LineSegments')).toHaveLength(0);
    });

    it('places the pelvis at its world position', () => {
      const pelvis = namedObject(root, 'Physical Bone pelvis');
      expectClose(pelvis.getWorldPosition(new Vector3()).toArray(), [0.041481, 0.952667, 0.239752]);
    });

    it('transforms the left thigh into the rotated mannequin frame', () => {
      const thigh = namedObject(root, 'Physical Bone thigh_l');
      const world = transform3DToMatrix(realGlobalTransform3D(thigh));
      expectClose(
        world.elements,
        [
          0.115132, -0.129402, 0.984886, 0, 0.987564, 0.121772, -0.099446, 0, -0.107063, 0.984087, 0.141813,
          0, 0.111954, 0.74422, 0.195756, 1,
        ]
      );
    });

    it('centres the thigh joint at the inverse body offset in local and world space', () => {
      const thigh = namedObject(root, 'Physical Bone thigh_l');
      const world = transform3DToMatrix(realGlobalTransform3D(thigh));
      const positions = jointLine(thigh).geometry.getAttribute('position').array;
      const origin = vertex(positions, 80);
      expectClose(origin, [-0.000001, -0.000358, 0.199961]);
      expectClose(new Vector3(...origin).applyMatrix4(world).toArray(), [0.090191, 0.940956, 0.224147]);
    });

    it('aims the two cones toward the thigh and pelvis', () => {
      const thigh = namedObject(root, 'Physical Bone thigh_l');
      const positions = jointLine(thigh).geometry.getAttribute('position').array;
      expect(positions).toHaveLength(90 * 2 * 3);
      // joint_3d_gizmo_plugin.cpp:45-67,238-279
      expectClose(vertex(positions, 0), [0.236181, 0.248707, -0.739285]);
      expectClose(vertex(positions, 81), [0.000005, 0.001433, -0.800037]);
      expectClose(vertex(positions, 89), [0.003813, 0.008393, 0.172199]);
      expectClose(vertex(positions, 90), [-0.185144, -0.934739, 0.504354]);
      expectClose(vertex(positions, 90 + 81), [0.157137, -0.919513, 0.561155]);
      expectClose(vertex(positions, 90 + 89), [-0.004872, -0.026645, 0.212092]);
    });
  });
});
