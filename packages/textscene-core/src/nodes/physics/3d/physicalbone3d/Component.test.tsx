import { seedGlbInstance } from '../../../../resources/testing/seedGlbInstance';
import { lineOpacities } from '../../../../r3f/testing/GizmoScene';
import { describe, expect, it } from 'vitest';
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

const gizmo: GizmoNodeCase = {
  nodePath,
  drawnFor: 'every-node',
  mount: ({ selectedPath, showGizmos, instantiated }) =>
    instantiated
      ? mountJointScene({
          header:
            '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://rig.tscn" id="1"]\n[node name="Host" type="Node3D"]\n',
          nodes: ['[node name="Root" parent="." instance=ExtResource("1")]\n'],
          files: { 'res://rig.tscn': fixture },
          selectedPath: selectedPath && 'Host/' + selectedPath,
          showGizmos,
        })
      : mountJointScene({ header: fixture, nodes: [], selectedPath, showGizmos }),
};

describeGizmoToggle('<PhysicalBone3D>', gizmo);
describeInstantiatedGizmo('<PhysicalBone3D>', gizmo);

async function lines(header: string) {
  return drawnLines(await mountJointScene({ header, nodes: [], selectedPath: nodePath }));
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
  it('mounts both physical bodies under an imported skeleton without drawing a joint', async () => {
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
        nodeText('UpperBody', 'PhysicalBone3D', parent + '/Simulator', { bone_name: '"upper"' }),
        nodeText('LowerBody', 'PhysicalBone3D', parent + '/Simulator', {
          bone_name: '"lower"',
          joint_type: '1',
        }),
      ],
    });
    expect(renderer.scene.instance.getObjectByName('LowerBody')).toBeDefined();
    expect(renderer.scene.instance.getObjectByName('UpperBody')).toBeDefined();
    expect(lineOpacities(renderer)).toEqual([]);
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
