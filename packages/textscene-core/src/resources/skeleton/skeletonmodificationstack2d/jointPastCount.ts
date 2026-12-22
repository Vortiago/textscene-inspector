import type { IndexedFamily } from '../../../godot/classdb/indexedFamily.js';
import {
  SKELETON_MODIFICATION_2D_CCDIK_JOINTS,
  SKELETON_MODIFICATION_2D_FABRIK_JOINTS,
  SKELETON_MODIFICATION_2D_JIGGLE_JOINTS,
} from '../../../godot/classdb/handRolledFamilies.js';
import { droppedWriteRule, type DroppingFamily } from '../../../linter/droppedWrites.js';
import { resourceRuleRegistry } from '../../../linter/ResourceRuleRegistry.js';

/** `chain` is the engine's name for the array of joints. */
function jointsOf<F extends IndexedFamily>(family: F, chain: string): DroppingFamily<F> {
  const { owner, outOfBounds } = family;
  return {
    family,
    noun: 'joint',
    refusal: `${owner}::_set opens with ERR_FAIL_INDEX_V(which, ${chain}.size(), false) (${outOfBounds.at})`,
  };
}

resourceRuleRegistry.register(
  droppedWriteRule(
    jointsOf(SKELETON_MODIFICATION_2D_CCDIK_JOINTS, 'ccdik_data_chain'),
    'skeletonmodification2dccdik-joint-index-out-of-range'
  )
);
resourceRuleRegistry.register(
  droppedWriteRule(
    jointsOf(SKELETON_MODIFICATION_2D_FABRIK_JOINTS, 'fabrik_data_chain'),
    'skeletonmodification2dfabrik-joint-index-out-of-range'
  )
);
resourceRuleRegistry.register(
  droppedWriteRule(
    jointsOf(SKELETON_MODIFICATION_2D_JIGGLE_JOINTS, 'jiggle_data_chain'),
    'skeletonmodification2djiggle-joint-index-out-of-range'
  )
);
