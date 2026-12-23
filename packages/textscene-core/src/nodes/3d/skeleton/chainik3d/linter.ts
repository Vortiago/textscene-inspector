import type { LintRule } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { CHAIN_IK_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(CHAIN_IK_3D_SETTINGS, 'chainik3d-setting-index-out-of-range'),
} as const satisfies RuleArms<string>;

const chainIK3DSettingIndexRule: LintRule = {
  meta: {
    name: 'valid-chainik3d-setting-indices',
    description: "Validates ChainIK3D's settings/<i>/… indices against setting_count",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, CHAIN_IK_3D_SETTINGS.owner),
    emits: armEmits(arms),
  },
  check: ({ node }) => droppedSettingReport(node, CHAIN_IK_3D_SETTINGS, arms.settingIndexOutOfRange),
};

ruleRegistry.register(chainIK3DSettingIndexRule);
