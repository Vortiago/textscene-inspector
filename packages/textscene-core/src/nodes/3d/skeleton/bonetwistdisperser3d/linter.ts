import type { LintRule, Diagnostic, RuleContext } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { droppedNestedWriteReport, type NestedArray } from '../../../../linter/droppedNestedWrites.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { firstSegment } from '../../../../godot/classdb/indexedKey.js';
import { BONE_TWIST_DISPERSER_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import { armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(
    BONE_TWIST_DISPERSER_3D_SETTINGS,
    'bonetwistdisperser3d-setting-index-out-of-range'
  ),
  jointIndexOutOfRange: {
    severity: 'error',
    ruleName: 'bonetwistdisperser3d-joint-index-out-of-range',
    grounding: { kind: 'engine', at: 'bone_twist_disperser_3d.cpp:502' },
  },
} as const satisfies RuleArms<string>;

const JOINTS: NestedArray = {
  family: BONE_TWIST_DISPERSER_3D_SETTINGS,
  segment: 'joints',
  countLeaf: 'joint_count',
  refusal:
    'set_joint_twist_amount tests ERR_FAIL_INDEX(p_joint, joints.size()) (bone_twist_disperser_3d.cpp:502)',
  reachesTest: (leaf) => firstSegment(leaf) === 'twist_amount',
};

function checkBoneTwistDisperser3D({ node }: RuleContext): Diagnostic[] {
  return [
    ...droppedSettingReport(node, BONE_TWIST_DISPERSER_3D_SETTINGS, arms.settingIndexOutOfRange),
    ...droppedNestedWriteReport(node, JOINTS, arms.jointIndexOutOfRange),
  ];
}

// No rule for `damping_curve` beside `joints/<j>/twist_amount`: `_update_curve` (:389-399) overwrites
// each amount from the curve, but `_validate_dynamic_prop` only adds `PROPERTY_USAGE_READ_ONLY`
// (:208-210) and keeps STORAGE, so Godot writes the pair on every save that uses a curve.
const boneTwistDisperser3DValidationRule: LintRule = {
  meta: {
    name: 'valid-bonetwistdisperser3d-settings',
    description:
      "Validates BoneTwistDisperser3D's settings/<i>/… indices against setting_count and its joint twist amounts against each setting's joint_count",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'BoneTwistDisperser3D'),
    emits: armEmits(arms),
  },
  check: checkBoneTwistDisperser3D,
};

ruleRegistry.register(boneTwistDisperser3DValidationRule);
