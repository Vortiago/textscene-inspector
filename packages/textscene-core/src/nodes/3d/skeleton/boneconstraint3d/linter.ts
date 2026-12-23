import type { LintRule } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { BONE_CONSTRAINT_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(
    BONE_CONSTRAINT_3D_SETTINGS,
    'boneconstraint3d-setting-index-out-of-range'
  ),
} as const satisfies RuleArms<string>;

const boneConstraint3DSettingIndexRule: LintRule = {
  meta: {
    name: 'valid-boneconstraint3d-setting-indices',
    description: "Validates BoneConstraint3D's settings/<i>/… indices against setting_count",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, BONE_CONSTRAINT_3D_SETTINGS.owner),
    emits: armEmits(arms),
  },
  check: ({ node }) => droppedSettingReport(node, BONE_CONSTRAINT_3D_SETTINGS, arms.settingIndexOutOfRange),
};

ruleRegistry.register(boneConstraint3DSettingIndexRule);
