import { describe, expect, it } from 'vitest';
import { runPass } from '../../../../r3f/liveSceneTree.testkit';
import { animatedPose } from '../../../3d/testing/animatedPose.testkit';
import type { BoneSeat } from '../../../3d/skeleton3d/useSeatedGroup';
import { NO_PATCHES, type NodePatches } from '../../../../r3f/nodePatch';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import { seatPhysicalBones, withPhysicalBoneEntrySeats, withPhysicalBoneResets } from './physicalBoneSeats';
import { attachmentBindings } from '../../../3d/skeleton/boneattachment3d/attachmentBindings';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import {
  B1,
  BODY,
  BONES,
  COPY,
  DRIVER,
  expectPlaced,
  expectTransform,
  HALF_Z,
  IDENTITY,
  placedLocalOf,
  QUARTER_Z,
  scene,
  treeOf,
  type Rows,
  type SceneParts,
} from './physicalBoneScene.testkit';

function seatOf(parts: SceneParts, path = BODY): BoneSeat | undefined {
  return runPass(seatPhysicalBones, treeOf(scene(parts))).get(path);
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
    expectPlaced({ bone }, IDENTITY, [0, 0.5, 0]);
  });

  it('seats an empty bone_name on the skeleton alone', () => {
    expectPlaced({}, IDENTITY, [0, 0, 0]);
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
    expectPlaced(
      { modifier: COPY, simulator: 'active = false\n', bone: 'bone_name = "b1"\n' },
      QUARTER_Z,
      [0.5, 2.5, 0]
    );
  });

  // The driver puts b0 at (3, 0, 0), and the copy after it leaves the entry seat.
  it('seats an inactive simulator before the modifiers of a skeleton that an attachment drives', () => {
    const parts = { simulator: 'active = false\n', bone: 'bone_name = "b1"\n', modifier: DRIVER + COPY };
    expectPlaced(parts, QUARTER_Z, [3.5, 1, 0]);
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

  it('does not follow the clip under an inactive simulator', () => {
    expect(seatOf({ simulator: 'active = false\n', bone: 'bone_name = "b0"\n' })).toBeUndefined();
  });

  // physical_bone_simulator_3d.cpp:138-145, :366-380
  it('holds the entry seat of a second body on a bone that the first body binds', () => {
    const sibling =
      '[node name="Twin" type="PhysicalBone3D" parent="Skeleton3D/Simulator"]\nbone_name = "b1"\n';
    const parts = { modifier: COPY, bone: 'bone_name = "b1"\n', sibling };
    expectPlaced(parts, QUARTER_Z, [0.5, 2.5, 0], 'Root/Skeleton3D/Simulator/Twin');
  });
});

describe('the simulator a PhysicalBone3D finds', () => {
  // physical_bone_3d.cpp:1047-1054, skeleton_3d.cpp:274-285
  it('seats a bone directly under a Skeleton3D through the skeleton simulator', () => {
    const seat = seatOf({ parent: 'Skeleton3D', bone: 'bone_name = "b0"\n' }, 'Root/Skeleton3D/Body');
    expectLocal(seat, IDENTITY, [0, 1.5, 0]);
  });

  // skeleton_3d.cpp:1369-1375
  it('does not follow a clip when the skeleton does not animate its physical bones', () => {
    const parts = {
      parent: 'Skeleton3D',
      skeleton: 'animate_physical_bones = false\n',
      bone: 'bone_name = "b0"\n',
    };
    expect(seatOf(parts, 'Root/Skeleton3D/Body')).toBeUndefined();
  });

  // physical_bone_3d.cpp:97-99
  it.each<[string, SceneParts, string]>([
    ['a parent that is no simulator', { simulatorType: 'Node3D' }, 'Root/Skeleton3D/Simulator/Body'],
    ['a simulator outside a skeleton', { holder: '.', parent: 'Simulator' }, 'Root/Simulator/Body'],
  ])('keeps the stored transform under %s', (_, parts, path) => {
    expect(placedLocalOf({ ...parts, bone: 'bone_name = "b0"\n' }, path)).toBeUndefined();
  });
});

describe('a PhysicalBone3D on a skeleton that a BoneAttachment3D carries', () => {
  const carried = (simulator: string, bodyParent: string, skeleton: string) => `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Arm" type="Skeleton3D" parent="."]
bones/0/name = "hand"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0)
bones/0/position = Vector3(0, 4, 0)
[node name="Grip" type="BoneAttachment3D" parent="Arm"]
bone_name = "hand"
[node name="Skeleton3D" type="Skeleton3D" parent="Arm/Grip"]
${skeleton}${BONES}${simulator}[node name="Body" type="PhysicalBone3D" parent="Arm/Grip/Skeleton3D${bodyParent}"]
bone_name = "b0"
top_level = true
`;

  // hand (0, 4, 0) * b0 (0, 1.5, 0)
  const simulator = '[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Arm/Grip/Skeleton3D"]\n';
  it.each([
    ['an active simulator', simulator, '/Simulator', ''],
    ['an inactive simulator', simulator + 'active = false\n', '/Simulator', ''],
    ["the skeleton's own simulator", '', '', ''],
    ["the skeleton's own simulator, turned off", '', '', 'animate_physical_bones = false\n'],
  ])(
    'stands on the global the attachment gives the skeleton through %s',
    (_, simulator, bodyParent, skeleton) => {
      const placed = runPass(liveNodePatches, treeOf(carried(simulator, bodyParent, skeleton)));
      const body = placed.get(`Root/Arm/Grip/Skeleton3D${bodyParent}/Body`)?.transform as Transform3D;
      expectTransform(body, IDENTITY, [0, 5.5, 0]);
    }
  );
});

/** A transform at `origin` with no turn. */
function at(x: number, y: number, z: number): Transform3D {
  return { ...identityTransform3D(), origin: { x, y, z } };
}

describe('the patches with each PhysicalBone3D at its entry seat', () => {
  function seatedPatches(parts: SceneParts, placed: NodePatches = NO_PATCHES): NodePatches {
    return withPhysicalBoneEntrySeats(treeOf(scene(parts)), placed);
  }

  it('lays the seat over the body as its transform', () => {
    expectTransform(
      seatedPatches({ bone: B1 }).get(BODY)?.transform as Transform3D,
      QUARTER_Z,
      [0.5, 2.5, 0]
    );
  });

  it('returns the patches it gets where no simulator seats a body', () => {
    const placed: NodePatches = new Map([['Root/Skeleton3D', { visible: false }]]);
    expect(seatedPatches({ simulatorType: 'Node3D' }, placed)).toBe(placed);
  });

  it('keeps the other values of a patch the body already has (edge case)', () => {
    const placed: NodePatches = new Map([[BODY, { visible: false }]]);
    expect(seatedPatches({ bone: B1 }, placed).get(BODY)?.visible).toBe(false);
  });
});

// physical_bone_simulator_3d.cpp:366-380 resets each bound body on every pass of an active simulator.
describe('the patches with each body that an active simulator resets', () => {
  function resetPatches(parts: SceneParts, placed: NodePatches): NodePatches {
    const tree = treeOf(scene(parts));
    return withPhysicalBoneResets(tree, placed, () => attachmentBindings(tree, placed));
  }

  it('puts the body back on its seat over a transform a relay wrote', () => {
    const placed: NodePatches = new Map([[BODY, { transform: at(7, 0, 0) }]]);
    expectTransform(
      resetPatches({ bone: B1 }, placed).get(BODY)?.transform as Transform3D,
      QUARTER_Z,
      [0.5, 2.5, 0]
    );
  });

  it('returns the patches it gets where no body follows its bone', () => {
    const placed: NodePatches = new Map([[BODY, { transform: at(7, 0, 0) }]]);
    expect(resetPatches({ simulator: 'active = false\n', bone: B1 }, placed)).toBe(placed);
  });

  it('seats a top_level body on the skeleton where the patches move it (edge case)', () => {
    const placed: NodePatches = new Map([['Root/Skeleton3D', { transform: at(5, 0, 0) }]]);
    const parts = { bone: 'bone_name = "b0"\ntop_level = true\n' };
    expectTransform(resetPatches(parts, placed).get(BODY)?.transform as Transform3D, IDENTITY, [5, 1.5, 0]);
  });

  it('resets the body where it draws on a skeleton that an attachment carries past a relay (edge case)', () => {
    const tree = treeOf(`[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Arm" type="Skeleton3D" parent="."]
bones/0/name = "hand"
bones/0/position = Vector3(0, 4, 0)
[node name="Grip" type="BoneAttachment3D" parent="."]
use_external_skeleton = true
external_skeleton = NodePath("../Arm")
bone_name = "hand"
[node name="Skeleton3D" type="Skeleton3D" parent="Grip"]
${BONES}[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Grip/Skeleton3D"]
[node name="Body" type="PhysicalBone3D" parent="Grip/Skeleton3D/Simulator"]
bone_name = "b0"
top_level = true
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
remote_path = NodePath("../Arm")
`);
    const path = 'Root/Grip/Skeleton3D/Simulator/Body';
    const drawn = runPass(seatPhysicalBones, tree).get(path)!.localUnder(null);
    expect(runPass(liveNodePatches, tree).get(path)?.transform).toEqual(drawn);
  });
});
