import type { LintRule, Diagnostic, RuleArm, RuleContext } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { listWrittenIndices } from '../../../../linter/reportedIndices.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { SPRING_BONE_SIMULATOR_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import type { ElementWrites } from '../../../../linter/elementWrites.js';
import { emptiedByBones } from '../shared/jointsEmptiedByBones.js';
import { droppedNestedWriteReport, type NestedArray } from '../../../../linter/droppedNestedWrites.js';
import { isJointConfigLeaf, settingsInModes, type ModeBlock, type RefusedWrite } from './settingModes.js';
import { armDiagnostic, armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(
    SPRING_BONE_SIMULATOR_3D_SETTINGS,
    'springbonesimulator3d-setting-index-out-of-range'
  ),
  sharedConfigIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-shared-config-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:644' },
  },
  jointConfigIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-joint-config-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:914' },
  },
  collisionListIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-collision-list-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:1150' },
  },
  jointIndexOutOfRange: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-joint-index-out-of-range',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:918' },
  },
  collisionIndexOutOfRange: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-collision-index-out-of-range',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:1154' },
  },
  jointsEmptied: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-joints-emptied',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:1527' },
  },
} as const satisfies RuleArms<string>;

type RefusedWrites = ReadonlyMap<string, RefusedWrite>;

interface ModeReport {
  readonly block: ModeBlock;
  readonly arm: RuleArm;
  /** The message after the settings that it names. */
  readonly fault: string;
}

const MODE_REPORTS: readonly ModeReport[] = [
  {
    block: 'sharedConfig',
    arm: arms.sharedConfigIgnored,
    fault:
      'carry the shared rotation_axis/radius/stiffness/drag/gravity block below individual_config = true. ' +
      'set_radius and its siblings return before assigning while the config is individual ' +
      '(spring_bone_simulator_3d.cpp:644), so these values are dropped on load and the ' +
      'settings/<i>/joints/<j>/… block drives the chain instead.',
  },
  {
    block: 'jointConfig',
    arm: arms.jointConfigIgnored,
    fault:
      'tune settings/<i>/joints/<j>/… values on lines where individual_config is false. ' +
      'set_joint_radius and its siblings return before assigning unless the config is individual ' +
      '(spring_bone_simulator_3d.cpp:914), so these values are dropped on load.',
  },
  {
    block: 'collisions',
    arm: arms.collisionListIgnored,
    fault:
      'carry an explicit collision list on lines where enable_all_child_collisions is true. The flag ' +
      'starts as true (spring_bone_simulator_3d.h:145), and set_collision_path and set_collision_count ' +
      'return first in that state (spring_bone_simulator_3d.cpp:1150, :1181), so these lines are dropped ' +
      'on load. Set exclude_collisions instead, or turn the flag off above them.',
  },
  {
    block: 'excludedCollisions',
    arm: arms.collisionListIgnored,
    fault:
      'carry an exclude collision list on lines where enable_all_child_collisions is false. ' +
      'set_exclude_collision_path and set_exclude_collision_count return first in that state ' +
      '(spring_bone_simulator_3d.cpp:1094, :1125), so these lines are dropped on load and only ' +
      'the explicit collisions list is consulted.',
  },
];

function refusedByModeReport(node: RawNode, refused: RefusedWrites): Diagnostic[] {
  return MODE_REPORTS.flatMap(({ block, arm, fault }) => {
    const settings = new Map(
      [...refused.values()]
        .filter((write) => write.block === block)
        .map(({ indexText, index }) => [indexText, index] as const)
    );
    if (settings.size === 0) return [];
    const message = `SpringBoneSimulator3D setting(s) ${listWrittenIndices(settings)} ${fault}`;
    return [armDiagnostic(arm, node, message)];
  });
}

function droppedArrayWrites(node: RawNode, settings: ElementWrites): Diagnostic[] {
  const family = SPRING_BONE_SIMULATOR_3D_SETTINGS;
  const joints: NestedArray = {
    family,
    segment: 'joints',
    countLeaf: 'joint_count',
    refusal:
      'set_joint_radius and its siblings test ERR_FAIL_INDEX(p_joint, joints.size()) (spring_bone_simulator_3d.cpp:918)',
    reachesTest: isJointConfigLeaf,
    emptying: emptiedByBones('spring_bone_simulator_3d.cpp:1526-1527', arms.jointsEmptied),
  };
  const collisions: NestedArray = {
    family,
    segment: 'collisions',
    countLeaf: 'collision_count',
    refusal:
      'set_collision_path tests ERR_FAIL_INDEX(p_collision, setting_collisions.size()) (spring_bone_simulator_3d.cpp:1154)',
    reachesTest: () => true,
  };
  const excludedCollisions: NestedArray = {
    family,
    segment: 'exclude_collisions',
    countLeaf: 'exclude_collision_count',
    refusal:
      'set_exclude_collision_path tests ERR_FAIL_INDEX(p_collision, setting_exclude_collisions.size()) (spring_bone_simulator_3d.cpp:1098)',
    reachesTest: () => true,
  };
  return [
    ...droppedNestedWriteReport(node, joints, arms.jointIndexOutOfRange, settings),
    ...droppedNestedWriteReport(node, collisions, arms.collisionIndexOutOfRange, settings),
    ...droppedNestedWriteReport(node, excludedCollisions, arms.collisionIndexOutOfRange, settings),
  ];
}

function checkSpringBoneSimulator3D({ node }: RuleContext): Diagnostic[] {
  const outside = droppedSettingReport(node, SPRING_BONE_SIMULATOR_3D_SETTINGS, arms.settingIndexOutOfRange);
  const { settings, refused } = settingsInModes(node.rawProperties);
  return [...outside, ...refusedByModeReport(node, refused), ...droppedArrayWrites(node, settings)];
}

const springBoneSimulator3DValidationRule: LintRule = {
  meta: {
    name: 'valid-springbonesimulator3d-settings',
    description:
      "Validates SpringBoneSimulator3D's settings/<i>/… indices against setting_count, its joint and " +
      'collision indices against the counts of their setting, its ' +
      'two config modes against individual_config, and its two collision lists against ' +
      'enable_all_child_collisions',
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'SpringBoneSimulator3D'),
    emits: armEmits(arms),
  },
  check: checkSpringBoneSimulator3D,
};

ruleRegistry.register(springBoneSimulator3DValidationRule);
