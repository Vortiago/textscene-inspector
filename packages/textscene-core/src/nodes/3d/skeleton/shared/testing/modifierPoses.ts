import { expect } from 'vitest';
import { ribbonSource } from './ribbonSource';
import { TscnParser } from '../../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../../r3f/liveSceneTree';
import { contextOver } from '../../../../../r3f/liveSceneTree.testkit';
import { modifiersOf } from '../../../skeleton3d/sceneModifiers';
import { BonePoses, poseUnder } from '../../../skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../skeleton3d/types';
import '../../aimmodifier3d/index.r3f';
import '../../converttransformmodifier3d/index.r3f';
import '../../copytransformmodifier3d/index.r3f';
import '../../twoboneik3d/index.r3f';

type Rotation = [number, number, number, number];
type Pose = Record<string, Rotation>;

const aim = 'unit-aim-modifier-3d-ribbon.tscn';
const copy = 'unit-copy-transform-modifier-3d-ribbon.tscn';
const convert = 'unit-convert-transform-modifier-3d-ribbon.tscn';
const ik = 'unit-two-bone-ik-3d-ribbon.tscn';

function ribbon(scene: string, variant: string, edits: Pose, changes: Record<string, string> = {}) {
  const source = ribbonSource(scene, changes);
  const expected = {
    b0: identity,
    b1: identity,
    b2: turned,
    b3: identity,
    b4: identity,
    b5: identity,
    ...edits,
  };
  return { scene, variant, source, expected };
}

const turned: Rotation = [0, 0, 0.5, 0.866025];
const identity: Rotation = [0, 0, 0, 1];
const solved: Pose = { b1: [0, 0, 0.603014, 0.797731], b3: [0, 0, -0.957362, 0.288892] };

/** @canonical Ribbon variants and local rotations measured at modification_processed in Godot */
export const modifierPoses = [
  ribbon(aim, 'aim', { b3: [0, 0, -0.90181, 0.432133] }),
  ribbon(copy, 'copy', { b4: [0, 0, 0.5, 0.866025] }),
  ribbon(convert, 'convert', { b4: [0, 0, -0.5, 0.866025] }),
  ...[true, false].map((relative) =>
    ribbon(
      convert,
      `invalid axis relative=${relative}`,
      { b4: relative ? [0, -0.707107, 0, 0.707107] : identity },
      {
        'bones/4/rest': 'bones/4/rest = Transform3D(0, 0, -1, 0, 1, 0, 1, 0, 0, 0, 0, 0)',
        'bones/4/rotation': 'bones/4/rotation = Quaternion(1, 0, 0, 0)',
        'settings/0/apply/axis': `settings/0/apply/axis = 3\nsettings/0/relative = ${relative}`,
      }
    )
  ),
  ribbon(ik, 'two bone', solved),
  ribbon(
    ik,
    'reversed bones',
    { b1: [0, 0, 0.27877, 0.960358], b3: [0, 0, -0.238757, 0.971079] },
    {
      'settings/0/root_bone_name': 'settings/0/root_bone_name = "b3"',
      'settings/0/middle_bone_name': 'settings/0/middle_bone_name = "b1"',
    }
  ),
  ribbon(
    ik,
    'missing pole',
    { b1: identity, b3: identity },
    {
      'settings/0/pole_node': 'settings/0/pole_node = NodePath("../../Missing")',
    }
  ),
  ...['end_bone/', 'end_bone//extra'].map((option) =>
    ribbon(ik, option, solved, {
      'settings/0/end_bone_name': `settings/0/${option} = 5`,
    })
  ),
  ribbon(
    ik,
    'quoted length',
    { b1: solved.b1!, b3: [0, 0, 0.881235, 0.472679] },
    {
      'settings/0/end_bone_name': `settings/0/use_virtual_end = true
settings/0/end_bone/direction = 0
settings/0/end_bone/length = "0.4"`,
    }
  ),
];

/** @canonical Local rotations after parsing and applying a ribbon scene's registered modifiers */
export function previewRotations(source: string): Pose {
  const scene = new TscnParser().parse(source);
  const tree = liveTreeOf(scene.nodes, contextOver(scene, {}));
  const rig = tree.at('Root/Skeleton3D')!;
  const { bones, showRestOnly } = rig.step.node.properties as Skeleton3DProperties;
  const { edits } = modifiersOf(rig, tree, new Map());
  const pose = poseUnder(new BonePoses(bones, showRestOnly), edits);
  return Object.fromEntries(
    bones.map(({ name }, index) => {
      const { x, y, z, w } = pose.poseRotation(index);
      return [name, [x, y, z, w] as Rotation];
    })
  );
}

/** @canonical Compare every ribbon bone's local rotation up to quaternion sign */
export function checkRotations({ scene, variant, expected }: (typeof modifierPoses)[number], actual: Pose) {
  expect(Object.keys(actual).sort(), `${scene} (${variant}) bones`).toEqual(Object.keys(expected).sort());
  for (const [bone, rotation] of Object.entries(expected)) {
    const label = `${scene} (${variant}) ${bone}`;
    const measured = actual[bone]!;
    expect(measured, label).toHaveLength(4);
    // q and -q encode the same rotation.
    const dot = rotation.reduce((sum, value, index) => sum + value * measured[index]!, 0);
    const sign = dot < 0 ? -1 : 1;
    rotation.forEach((value, index) =>
      expect(measured[index], `${label}.${'xyzw'[index]}`).toBeCloseTo(sign * value, 5)
    );
  }
}
