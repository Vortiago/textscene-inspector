import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { contextOver, runPass, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { placedPropertiesOf } from '../../../../r3f/placedProperty';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import { NO_PATCHES, type NodePatches } from '../../../../r3f/nodePatch';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { animatedPose } from '../../../3d/testing/animatedPose.testkit';
import type { BoneSeat } from '../../../3d/skeleton3d/useSeatedGroup';
import { seatPhysicalBones, withPhysicalBoneSeats } from './physicalBoneSeats';
import './index';
import '../../../3d/skeleton3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index.r3f';
import '../../../3d/skeleton/copytransformmodifier3d/index';
import '../../../3d/skeleton/copytransformmodifier3d/index.r3f';
import '../../../3d/skeleton/boneattachment3d/index';
import '../../../3d/skeleton/boneattachment3d/index.r3f';
import '../../../3d/remotetransform3d/index';

/** b0 posed off its rest at (0, 1.5, 0), and b1 a quarter turn about Z under it, global at (0.5, 2.5, 0). */
const BONES = `bones/0/name = "b0"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)
bones/0/position = Vector3(0, 1.5, 0)
bones/1/name = "b1"
bones/1/parent = 0
bones/1/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 1, 0)
bones/1/position = Vector3(0.5, 1, 0)
bones/1/rotation = Quaternion(0, 0, 0.7071068, 0.7071068)
`;

/** A stored transform no case seats on, so a case that keeps it reads it back. */
const STORED = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)\n';

/** Copies b1's rotation onto b0, so b1 composes at (-1, 2, 0) with a half turn about Z. */
const COPY = `[node name="Copy" type="CopyTransformModifier3D" parent="Skeleton3D"]
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_bone_name = "b1"
settings/0/copy = 2
settings/0/relative = false
`;

/** An override_pose attachment, which draws the skeleton through an attachment frame. */
const DRIVER = `[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
override_pose = true
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
`;

interface SceneParts {
  skeleton?: string;
  simulator?: string;
  simulatorType?: string;
  holder?: string;
  bone?: string;
  parent?: string;
  modifier?: string;
  laterModifier?: string;
  sibling?: string;
}

/** A skeleton at (1, 2, 3) with a simulator, and a PhysicalBone3D `Body` under `parent`. */
function scene({
  skeleton = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)\n',
  simulator = '',
  simulatorType = 'PhysicalBoneSimulator3D',
  holder = 'Skeleton3D',
  bone = '',
  parent = 'Skeleton3D/Simulator',
  modifier = '',
  laterModifier = '',
  sibling = '',
}: SceneParts): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
${skeleton}${BONES}${modifier}[node name="Simulator" type="${simulatorType}" parent="${holder}"]
${simulator}[node name="Body" type="PhysicalBone3D" parent="${parent}"]
${STORED}${bone}${laterModifier}${sibling}`;
}

function seatOf(parts: SceneParts, path = 'Root/Skeleton3D/Simulator/Body'): BoneSeat | undefined {
  const main = new TscnParser().parse(scene(parts));
  return runPass(seatPhysicalBones, liveTreeOf(main.nodes, contextOver(main, {}))).get(path);
}

/** A basis by its rows, as `Transform3D` stores it. */
type Rows = readonly [readonly number[], readonly number[], readonly number[]];
const IDENTITY: Rows = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const QUARTER_Z: Rows = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 0, 1],
];
const HALF_Z: Rows = [
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
];

function expectTransform(actual: Transform3D, [x, y, z]: Rows, origin: readonly number[]): void {
  const read = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];
  const flat = [
    ...read(actual.basis_x),
    ...read(actual.basis_y),
    ...read(actual.basis_z),
    ...read(actual.origin),
  ];
  [...x, ...y, ...z, ...origin].forEach((value, i) => expect(flat[i]).toBeCloseTo(value, 5));
}

/** Expects the seat's local transform in the file pose. */
function expectLocal(seat: BoneSeat | undefined, rows: Rows, origin: readonly number[]) {
  expect(seat).toBeDefined();
  expectTransform(seat!.localUnder(null), rows, origin);
}

describe('the seat of a PhysicalBone3D under a simulator', () => {
  // skeleton (1, 2, 3) * b0 (0, 1.5, 0) * body_offset (0, 0.5, 0), under the simulator at (1, 2, 3).
  it('replaces the stored transform with the skeleton, the bone pose and the body offset', () => {
    const bone = 'bone_name = "b0"\nbody_offset = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0)\n';
    expectLocal(seatOf({ bone }), IDENTITY, [0, 2, 0]);
  });

  // b1 (0.5, 2.5, 0) turns the offset (1, 0, 0) onto (0, 1, 0).
  it('turns the body offset with the bone pose', () => {
    const bone = 'bone_name = "b1"\nbody_offset = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)\n';
    expectLocal(seatOf({ bone }), QUARTER_Z, [0.5, 3.5, 0]);
  });

  // physical_bone_3d.cpp:100-101
  it('seats a bone_name no bone carries on the skeleton and the body offset', () => {
    const bone = 'bone_name = "ghost"\nbody_offset = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0)\n';
    expectLocal(seatOf({ bone }), IDENTITY, [0, 0.5, 0]);
  });

  it('seats an empty bone_name on the skeleton alone', () => {
    expectLocal(seatOf({}), IDENTITY, [0, 0, 0]);
  });

  // basis.cpp:56-72
  it('drops the scale and the shear of the body offset', () => {
    const bone = 'bone_name = "b0"\nbody_offset = Transform3D(2, 1, 0, 0, 3, 0, 0, 0, 4, 0, 0.5, 0)\n';
    expectLocal(seatOf({ bone }), IDENTITY, [0, 2, 0]);
  });

  // vector3.h:548-558
  it('keeps the zero basis of a body offset that has none', () => {
    const bone = 'bone_name = "b0"\nbody_offset = Transform3D(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0)\n';
    const ZERO: Rows = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    expectLocal(seatOf({ bone }), ZERO, [0, 2, 0]);
  });

  // Global (1, 6, 3) at the identity, read under the simulator, which takes the skeleton's scale 2.
  it('drops the skeleton scale from the global transform, not from the local one', () => {
    const skeleton = 'transform = Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 1, 2, 3)\n';
    const bone = 'bone_name = "b0"\nbody_offset = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0)\n';
    expectLocal(
      seatOf({ skeleton, bone }),
      [
        [0.5, 0, 0],
        [0, 0.5, 0],
        [0, 0, 0.5],
      ],
      [0, 2, 0]
    );
  });

  it('reads the global transform under the simulator transform', () => {
    const simulator = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1)\n';
    expectLocal(seatOf({ simulator, bone: 'bone_name = "b0"\n' }), IDENTITY, [0, 1.5, -1]);
  });

  // node_3d.cpp:415-417
  it('takes the global transform as its local one when top_level', () => {
    expectLocal(seatOf({ bone: 'bone_name = "b0"\ntop_level = true\n' }), IDENTITY, [1, 3.5, 3]);
  });

  it('seats on the rest while show_rest_only is on', () => {
    const bone = 'bone_name = "b1"\n';
    expectLocal(seatOf({ skeleton: 'show_rest_only = true\n', bone }), IDENTITY, [0.5, 2, 0]);
  });

  // physical_bone_simulator_3d.cpp:366-380, skeleton_3d.cpp:1166-1204
  it('seats an active simulator on the pose the modifiers before it leave', () => {
    expectLocal(seatOf({ modifier: COPY, bone: 'bone_name = "b1"\n' }), HALF_Z, [-1, 2, 0]);
  });

  it('seats an active simulator before the modifiers after it', () => {
    expectLocal(seatOf({ laterModifier: COPY, bone: 'bone_name = "b1"\n' }), QUARTER_Z, [0.5, 2.5, 0]);
  });

  // skeleton_modifier_3d.cpp:119-121
  it('seats an inactive simulator once, on the pose before any modifier', () => {
    const seat = seatOf({ modifier: COPY, simulator: 'active = false\n', bone: 'bone_name = "b1"\n' });
    expectLocal(seat, QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('seats an inactive simulator before the modifiers of a skeleton that an attachment drives', () => {
    const parts = { simulator: 'active = false\n', bone: 'bone_name = "b1"\n' };
    const modified = seatOf({ ...parts, modifier: DRIVER + COPY })!;
    const unmodified = seatOf({ ...parts, modifier: DRIVER })!;
    expect(modified.localUnder(null)).toEqual(unmodified.localUnder(null));
  });
});

describe('a PhysicalBone3D under a playing clip', () => {
  const turned = animatedPose('b0', { position: { x: 0, y: 3, z: 0 } });

  it('follows the clip under an active simulator', () => {
    const seat = seatOf({ bone: 'bone_name = "b0"\n' })!;
    expect(seat.posePath).toBe('Root/Skeleton3D');
    expectTransform(seat.localUnder(turned), IDENTITY, [0, 3, 0]);
  });

  it('follows the clip without the modifiers after the simulator', () => {
    const seat = seatOf({ laterModifier: COPY, bone: 'bone_name = "b0"\n' })!;
    expectTransform(seat.localUnder(turned), IDENTITY, [0, 3, 0]);
  });

  it('holds the entry seat under an inactive simulator', () => {
    const seat = seatOf({ simulator: 'active = false\n', bone: 'bone_name = "b0"\n' })!;
    expect(seat.posePath).toBeNull();
  });

  // physical_bone_simulator_3d.cpp:138-145, :366-380
  it('holds the entry seat of a second body on a bone that the first body binds', () => {
    const sibling =
      '[node name="Twin" type="PhysicalBone3D" parent="Skeleton3D/Simulator"]\nbone_name = "b1"\n';
    const parts = { modifier: COPY, bone: 'bone_name = "b1"\n', sibling };
    const twin = seatOf(parts, 'Root/Skeleton3D/Simulator/Twin');
    expect(twin?.posePath).toBeNull();
    expectLocal(twin, QUARTER_Z, [0.5, 2.5, 0]);
  });
});

describe('the simulator a PhysicalBone3D finds', () => {
  // physical_bone_3d.cpp:1047-1054, skeleton_3d.cpp:274-285
  it('seats a bone directly under a Skeleton3D through the skeleton simulator', () => {
    const seat = seatOf({ parent: 'Skeleton3D', bone: 'bone_name = "b0"\n' }, 'Root/Skeleton3D/Body');
    expectLocal(seat, IDENTITY, [0, 1.5, 0]);
  });

  // skeleton_3d.cpp:1369-1375
  it('holds the entry seat when the skeleton does not animate its physical bones', () => {
    const seat = seatOf(
      { parent: 'Skeleton3D', skeleton: 'animate_physical_bones = false\n', bone: 'bone_name = "b0"\n' },
      'Root/Skeleton3D/Body'
    );
    expect(seat?.posePath).toBeNull();
  });

  // physical_bone_3d.cpp:97-99
  it.each<[string, SceneParts, string]>([
    ['a parent that is no simulator', { simulatorType: 'Node3D' }, 'Root/Skeleton3D/Simulator/Body'],
    ['a simulator outside a skeleton', { holder: '.', parent: 'Simulator' }, 'Root/Simulator/Body'],
  ])('keeps the stored transform under %s', (_, parts, path) => {
    expect(seatOf({ ...parts, bone: 'bone_name = "b0"\n' }, path)).toBeUndefined();
  });
});

describe('a PhysicalBone3D on a skeleton that a BoneAttachment3D carries', () => {
  const CARRIED = `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Arm" type="Skeleton3D" parent="."]
bones/0/name = "hand"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0)
bones/0/position = Vector3(0, 4, 0)
[node name="Grip" type="BoneAttachment3D" parent="Arm"]
bone_name = "hand"
[node name="Skeleton3D" type="Skeleton3D" parent="Arm/Grip"]
${BONES}[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Arm/Grip/Skeleton3D"]
[node name="Body" type="PhysicalBone3D" parent="Arm/Grip/Skeleton3D/Simulator"]
bone_name = "b0"
top_level = true
`;

  // hand (0, 4, 0) * b0 (0, 1.5, 0)
  it('seats on the global the attachment gives the skeleton', () => {
    const main = new TscnParser().parse(CARRIED);
    const seats = runPass(seatPhysicalBones, liveTreeOf(main.nodes, contextOver(main, {})));
    expectLocal(seats.get('Root/Arm/Grip/Skeleton3D/Simulator/Body'), IDENTITY, [0, 5.5, 0]);
  });
});

describe('the patches with each seated PhysicalBone3D at its seat', () => {
  const BODY = 'Root/Skeleton3D/Simulator/Body';

  function seatedPatches(parts: SceneParts, placed: NodePatches = NO_PATCHES): NodePatches {
    const main = new TscnParser().parse(scene(parts));
    return withPhysicalBoneSeats(liveTreeOf(main.nodes, contextOver(main, {})), placed);
  }

  it('lays the seat over the body as its transform', () => {
    const transform = seatedPatches({ bone: 'bone_name = "b1"\n' }).get(BODY)?.transform as Transform3D;
    expectTransform(transform, QUARTER_Z, [0.5, 2.5, 0]);
  });

  it('returns the patches it gets where no simulator seats a body', () => {
    const placed: NodePatches = new Map([['Root/Skeleton3D', { visible: false }]]);
    expect(seatedPatches({ simulatorType: 'Node3D' }, placed)).toBe(placed);
  });

  it('keeps the other values of a patch the body already has (edge case)', () => {
    const placed: NodePatches = new Map([[BODY, { visible: false }]]);
    expect(seatedPatches({ bone: 'bone_name = "b1"\n' }, placed).get(BODY)?.visible).toBe(false);
  });
});

describe('the placed transform a reader gets for a PhysicalBone3D', () => {
  const BODY = 'Root/Skeleton3D/Simulator/Body';

  function placedTransformOf(parts: SceneParts) {
    const main = new TscnParser().parse(scene(parts));
    const tree = liveTreeOf(main.nodes, contextOver(main, {}));
    return placedPropertiesOf(tree, treeSnapshot(tree))(tree.at(BODY)!, null, 'transform');
  }

  it('reads the seat, not the stored transform', () => {
    const quarterZAtB1 = [...QUARTER_Z.flat(), 0.5, 2.5, 0];
    expect(placedTransformOf({ bone: 'bone_name = "b1"\n' })).toMatchObject({
      value: quarterZAtB1.map((value) => expect.closeTo(value, 6)),
    });
  });

  it('reads nothing of its own where no simulator seats it (edge case)', () => {
    expect(placedTransformOf({ simulatorType: 'Node3D' })).toBeUndefined();
  });
});

describe('a RemoteTransform3D under a seated PhysicalBone3D', () => {
  // remote_transform_3d.cpp:118-126 pushes the global transform the body takes on its seat.
  it('pushes the seat of the body to its remote node', () => {
    const sibling = `[node name="Relay" type="RemoteTransform3D" parent="Skeleton3D/Simulator/Body"]
remote_path = NodePath("../../../../Marker")
[node name="Marker" type="Node3D" parent="."]
`;
    const main = new TscnParser().parse(scene({ bone: 'bone_name = "b1"\n', sibling }));
    const patches = runPass(liveNodePatches, liveTreeOf(main.nodes, contextOver(main, {})));
    expectTransform(patches.get('Root/Marker')?.transform as Transform3D, QUARTER_Z, [1.5, 4.5, 3]);
  });
});
