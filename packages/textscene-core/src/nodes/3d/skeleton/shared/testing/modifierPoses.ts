import { expect } from 'vitest';
import { ribbonSource } from './ribbonSource';
import { translated } from '../../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../../r3f/liveSceneTree';
import { contextOver } from '../../../../../r3f/liveSceneTree.testkit';
import { modifiersOf } from '../../../skeleton3d/sceneModifiers';
import { BonePoses, poseUnder } from '../../../skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../skeleton3d/types';
import '../../aimmodifier3d/index.r3f';
import '../../converttransformmodifier3d/index.r3f';
import '../../copytransformmodifier3d/index.r3f';
import '../../lookatmodifier3d/index.r3f';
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

function lookAt(
  variant: string,
  edits: Pose,
  properties: string[] = [],
  changes: Record<string, string> = {}
) {
  return ribbon('unit-look-at-modifier-3d-ribbon.tscn', variant, edits, {
    ...(properties.length
      ? { primary_rotation_axis: ['primary_rotation_axis = 2', ...properties].join('\n') }
      : {}),
    ...changes,
  });
}

const offPlane = { transform: 'transform = ' + translated(1, -1, 1) };
const onAxis = { transform: 'transform = ' + translated(0, 0.1, -1) };
const coincident = { transform: 'transform = ' + translated(0, 0.10000001, 0) };
const rotatedCoincident = {
  ...coincident,
  'bones/2/rest':
    'bones/2/rest = Transform3D(-0.33333334, -0.6666667, -0.6666667, -0.6666667, -0.33333334, 0.6666667, -0.6666667, 0.6666667, -0.33333334, 0, -0.2, 0)',
};
const missingTarget = { target_node: 'target_node = NodePath("../../Missing")' };
const b3 = { bone_name: 'bone_name = "b3"' };

const turned: Rotation = [0, 0, 0.5, 0.866025];
const identity: Rotation = [0, 0, 0, 1];
const solved: Pose = { b1: [0, 0, 0.603014, 0.797731], b3: [0, 0, -0.957362, 0.288892] };

/** @canonical Ribbon variants and local rotations measured on the first pose update in Godot */
export const modifierPoses = [
  ribbon(aim, 'aim', { b3: [0, 0, -0.90181, 0.432133] }),
  lookAt('default', { b2: [0, 0, -0.4718579, 0.8816746] }),
  lookAt('relative', { b2: [0, 0, -0.471858, 0.8816746] }, ['relative = true']),
  lookAt('external origin', { b2: [0, 0, -0.4068386, 0.9135001] }, [
    'origin_from = 2',
    'origin_external_node = NodePath("../../Origin")',
  ]),
  lookAt('bone origin', { b2: [0, 0, -0.6297782, 0.776775] }, ['origin_from = 1', 'origin_bone_name = "b4"']),
  lookAt('local offset', { b2: [0, 0, -0.5695948, 0.8219256] }, ['origin_offset = Vector3(0.2, -0.1, 0)']),
  lookAt(
    'scaled and rotated skeleton',
    { b2: [-0.098389, 0.1797829, 0.8586064, -0.4698859] },
    ['origin_offset = Vector3(0.2, -0.1, 0.1)'],
    {
      'bones/0/name': 'transform = Transform3D(0, -2, 0, 1, 0, 0, 0, 0, 3, 1, 2, 1)\nbones/0/name = "b0"',
    }
  ),
  lookAt(
    'offset in a scaled bone',
    { b2: [0, 0, 0.333472, 0.94276] },
    ['origin_from = 1', 'origin_bone = 2', 'origin_offset = Vector3(0, 1, 0)'],
    {
      'bones/2/scale': 'bones/2/scale = Vector3(1, 2, 1)',
    }
  ),
  lookAt('zero width limit', { b2: identity }, [
    'use_angle_limitation = true',
    'primary_damp_threshold = 0.5',
    'primary_limit_angle = 0',
  ]),
  lookAt('below damping threshold', { b2: [0, 0, -0.4718579, 0.8816746] }, [
    'use_angle_limitation = true',
    'primary_damp_threshold = 0.5',
    'primary_limit_angle = 4',
  ]),
  lookAt(
    'signed damping relative to a rotated rest',
    { b2: [0, 0, 0.0556016, 0.998453] },
    [
      'use_angle_limitation = true',
      'symmetry_limitation = false',
      'primary_negative_limit_angle = 1.5',
      'primary_negative_damp_threshold = 0.2',
    ],
    {
      'bones/2/rest': 'bones/2/rest = Transform3D(0, -1, 0, 1, 0, 0, 0, 0, 1, 0, -0.2, 0)',
    }
  ),
  lookAt('b3', { b3: [0, 0, 0.9018099, -0.432133] }, [], b3),
  lookAt(
    'damping',
    { b3: [0, 0, -0.2544283, 0.9670916] },
    ['use_angle_limitation = true', 'primary_limit_angle = 1.0472', 'primary_damp_threshold = 0.5'],
    b3
  ),
  lookAt(
    'linear spline',
    { b3: [0, 0, -0.8144943, 0.5801716] },
    ['use_angle_limitation = true', 'primary_limit_angle = 4.1887902', 'primary_damp_threshold = 0.5'],
    b3
  ),
  lookAt('duration', { b2: identity }, ['duration = 0.5']),
  lookAt('quoted forward_axis', { b2: [0, 0, -0.4718579, 0.8816746] }, [], {
    forward_axis: 'forward_axis = "3"',
  }),
  lookAt('empty active', { b2: turned }, ['active = ""']),
  lookAt('active = "false"', { b2: [0, 0, -0.4718579, 0.8816746] }, ['active = "false"']),
  lookAt('Vector2 origin_offset', { b2: [0, 0, -0.5695948, 0.8219256] }, [
    'origin_offset = Vector2(0.2, -0.1)',
  ]),
  lookAt('quoted partial influence', { b2: [0, 0, 0.0161004, 0.9998704] }, ['influence = "0.5"']),
  lookAt('quoted duration', { b2: identity }, ['duration = "0.5"']),
  lookAt('overflowing duration', { b2: identity }, ['duration = 1e39']),
  lookAt('modifier as target', { b2: identity }, [], { target_node: 'target_node = NodePath(".")' }),
  lookAt('modifier as origin', { b2: [0, 0, -0.5257311, 0.8506508] }, [
    'origin_from = 2',
    'origin_external_node = NodePath(".")',
  ]),
  lookAt('missing child before parent step', { b2: turned }, [], {
    target_node: 'target_node = NodePath("Missing/..")',
  }),
  lookAt('missing target', { b2: turned }, [], missingTarget),
  lookAt('parallel to primary axis', { b2: turned }, [], onAxis),
  lookAt('primary alone', { b2: [0, 0, 0.3605967, 0.9327219] }, ['use_secondary_rotation = false'], offPlane),
  lookAt('secondary turn', { b2: [-0.2721383, -0.1052105, 0.3449068, 0.8921384] }, [], offPlane),
  lookAt(
    'positive primary and negative secondary',
    { b2: [-0.0743451, -0.0093418, 0.1243243, 0.9894084] },
    [
      'use_angle_limitation = true',
      'symmetry_limitation = false',
      'primary_positive_limit_angle = 0.25',
      'secondary_negative_limit_angle = 0.15',
    ],
    offPlane
  ),
  lookAt(
    'negative primary and positive secondary',
    { b2: [0.1697196, -0.0388446, -0.2196987, 0.9599056] },
    [
      'use_angle_limitation = true',
      'symmetry_limitation = false',
      'primary_negative_limit_angle = 0.45',
      'secondary_positive_limit_angle = 0.35',
    ],
    { transform: 'transform = ' + translated(-1, -1, -1) }
  ),
  lookAt(
    'secondary damping after a clipped primary turn',
    { b2: [-0.0668841, -0.003347, 0.049867, 0.9965082] },
    [
      'use_angle_limitation = true',
      'primary_limit_angle = 0.2',
      'secondary_limit_angle = 0.4',
      'secondary_damp_threshold = 0.1',
    ],
    offPlane
  ),
  lookAt(
    'relative with a shifted pose',
    { b2: [-0.2984528, -0.1553911, 0.4348821, 0.8352587] },
    ['relative = true'],
    {
      ...offPlane,
      'bones/2/position': 'bones/2/position = Vector3(0, -0.6, 0)',
    }
  ),
  lookAt('coincident target', { b2: [0, 0, 1, 0] }, [], coincident),
  lookAt('duration with coincident target', { b2: [0, 0, 1, 0] }, ['duration = 0.5'], coincident),
  lookAt(
    'duration with coincident target and rotated rest',
    { b2: identity },
    ['duration = 0.5'],
    rotatedCoincident
  ),
  lookAt(
    'coincident target outside a negative safe margin',
    { b2: [-0.5773504, -0.5773503, 0, 0.5773503] },
    ['duration = 0.5', 'origin_safe_margin = -0.1'],
    rotatedCoincident
  ),
  lookAt('duration with parallel target', { b2: turned }, ['duration = 0.5'], onAxis),
  lookAt('duration after missing target', { b2: turned }, ['duration = 0.5'], missingTarget),
  lookAt('duration before missing target', { b2: identity }, [], {
    target_node: 'duration = 0.5\n' + missingTarget.target_node,
  }),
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
