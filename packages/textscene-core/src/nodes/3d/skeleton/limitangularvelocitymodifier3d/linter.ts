import type { LintRule } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';

const arms = {
  chainIndexOutOfRange: pastCountArm(
    LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS,
    'limitangularvelocitymodifier3d-chain-index-out-of-range'
  ),
} as const satisfies RuleArms<string>;

const limitAngularVelocityModifier3DChainIndexRule: LintRule = {
  meta: {
    name: 'valid-limitangularvelocitymodifier3d-chain-indices',
    description: "Validates LimitAngularVelocityModifier3D's chains/<i>/… indices against chain_count",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) =>
      descendsFromClass(nodeType, LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS.owner),
    emits: armEmits(arms),
  },
  check: ({ node }) =>
    droppedSettingReport(node, LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS, arms.chainIndexOutOfRange),
};

ruleRegistry.register(limitAngularVelocityModifier3DChainIndexRule);
