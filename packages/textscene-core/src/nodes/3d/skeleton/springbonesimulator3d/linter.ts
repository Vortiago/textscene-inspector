import type { LintRule, Diagnostic, RuleArm, RuleContext } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { listWrittenIndices } from '../../../../linter/reportedIndices.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { ruleCount } from '../../../../godot/variant/intSlots.js';
import { SPRING_BONE_SIMULATOR_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import { emptiedByBones } from '../shared/jointsEmptiedByBones.js';
import { droppedNestedWriteReport, type NestedArray } from '../../../../linter/droppedNestedWrites.js';
import { isJointConfigLeaf, writesRefusedByMode, type ModeBlock, type RefusedWrite } from './settingModes.js';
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
      'tune settings/<i>/joints/<j>/… values with no individual_config = true above them. ' +
      'set_joint_radius and its siblings return before assigning unless the config is individual ' +
      '(spring_bone_simulator_3d.cpp:914), so these values are dropped on load.',
  },
  {
    block: 'collisions',
    arm: arms.collisionListIgnored,
    fault:
      'carry an explicit collision list with no enable_all_child_collisions = false above it. The flag ' +
      'starts as true (spring_bone_simulator_3d.h:145), and set_collision_path returns before storing ' +
      'the path in that state (spring_bone_simulator_3d.cpp:1150-1152), so the list is dropped on ' +
      'load. Set exclude_collisions instead, or turn the flag off above the list.',
  },
  {
    block: 'excludedCollisions',
    arm: arms.collisionListIgnored,
    fault:
      'carry an exclude collision list below enable_all_child_collisions = false. ' +
      'set_exclude_collision_path returns before storing the path in that state ' +
      '(spring_bone_simulator_3d.cpp:1094-1096), so these exclusions are dropped on load and only ' +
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

function droppedArrayWrites(node: RawNode, refused: RefusedWrites): Diagnostic[] {
  const family = SPRING_BONE_SIMULATOR_3D_SETTINGS;
  const joints: NestedArray = {
    family,
    segment: 'joints',
    countLeaf: 'joint_count',
    refusal:
      'set_joint_radius and its siblings test ERR_FAIL_INDEX(p_joint, joints.size()) (spring_bone_simulator_3d.cpp:918)',
    reachesTest: (leaf, key) => isJointConfigLeaf(leaf) && !refused.has(key),
    emptying: emptiedByBones('spring_bone_simulator_3d.cpp:1526-1527', arms.jointsEmptied),
  };
  const collisions: NestedArray = {
    family,
    segment: 'collisions',
    countLeaf: 'collision_count',
    refusal:
      'set_collision_path tests ERR_FAIL_INDEX(p_collision, setting_collisions.size()) (spring_bone_simulator_3d.cpp:1154)',
    reachesTest: (_leaf, key) => !refused.has(key),
  };
  const excludedCollisions: NestedArray = {
    family,
    segment: 'exclude_collisions',
    countLeaf: 'exclude_collision_count',
    refusal:
      'set_exclude_collision_path tests ERR_FAIL_INDEX(p_collision, setting_exclude_collisions.size()) (spring_bone_simulator_3d.cpp:1098)',
    reachesTest: (_leaf, key) => !refused.has(key),
  };
  return [
    ...droppedNestedWriteReport(node, joints, arms.jointIndexOutOfRange),
    ...droppedNestedWriteReport(node, collisions, arms.collisionIndexOutOfRange),
    ...droppedNestedWriteReport(node, excludedCollisions, arms.collisionIndexOutOfRange),
  ];
}

function checkSpringBoneSimulator3D({ node }: RuleContext): Diagnostic[] {
  const outside = droppedSettingReport(node, SPRING_BONE_SIMULATOR_3D_SETTINGS, arms.settingIndexOutOfRange);
  const settingCount = ruleCount(node.rawProperties.setting_count);
  if (settingCount === null) return outside;
  const refused = writesRefusedByMode(node.rawProperties, settingCount);
  return [...outside, ...refusedByModeReport(node, refused), ...droppedArrayWrites(node, refused)];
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
