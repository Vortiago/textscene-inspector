import {
  SKELETON_MODIFICATION_2D_CCDIK_JOINTS,
  SKELETON_MODIFICATION_2D_FABRIK_JOINTS,
  SKELETON_MODIFICATION_2D_JIGGLE_JOINTS,
} from '../../../godot/classdb/handRolledFamilies.js';
import { droppedByIndexGuard, droppedWriteRule } from '../../../linter/droppedWrites.js';
import { resourceRuleRegistry } from '../../../linter/ResourceRuleRegistry.js';

resourceRuleRegistry.register(
  droppedWriteRule(
    droppedByIndexGuard(SKELETON_MODIFICATION_2D_CCDIK_JOINTS, 'joint', 'ccdik_data_chain'),
    'skeletonmodification2dccdik-joint-index-out-of-range'
  )
);
resourceRuleRegistry.register(
  droppedWriteRule(
    droppedByIndexGuard(SKELETON_MODIFICATION_2D_FABRIK_JOINTS, 'joint', 'fabrik_data_chain'),
    'skeletonmodification2dfabrik-joint-index-out-of-range'
  )
);
resourceRuleRegistry.register(
  droppedWriteRule(
    droppedByIndexGuard(SKELETON_MODIFICATION_2D_JIGGLE_JOINTS, 'joint', 'jiggle_data_chain'),
    'skeletonmodification2djiggle-joint-index-out-of-range'
  )
);
