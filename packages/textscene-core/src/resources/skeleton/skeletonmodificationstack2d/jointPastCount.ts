import {
  SKELETON_MODIFICATION_2D_CCDIK_JOINTS,
  SKELETON_MODIFICATION_2D_FABRIK_JOINTS,
  SKELETON_MODIFICATION_2D_JIGGLE_JOINTS,
} from '../../../godot/classdb/handRolledFamilies.js';
import { droppedByIndexGuard, droppedWriteRule } from '../../../linter/droppedWrites.js';
import { resourceRuleRegistry } from '../../../linter/ResourceRuleRegistry.js';

const JOINT_CHAINS = [
  [
    SKELETON_MODIFICATION_2D_CCDIK_JOINTS,
    'ccdik_data_chain',
    'skeletonmodification2dccdik-joint-index-out-of-range',
  ],
  [
    SKELETON_MODIFICATION_2D_FABRIK_JOINTS,
    'fabrik_data_chain',
    'skeletonmodification2dfabrik-joint-index-out-of-range',
  ],
  [
    SKELETON_MODIFICATION_2D_JIGGLE_JOINTS,
    'jiggle_data_chain',
    'skeletonmodification2djiggle-joint-index-out-of-range',
  ],
] as const;

for (const [family, chain, ruleName] of JOINT_CHAINS) {
  resourceRuleRegistry.register(droppedWriteRule(droppedByIndexGuard(family, 'joint', chain), ruleName));
}
