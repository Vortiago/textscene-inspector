import { declaredLeafResolver } from '../../../../godot/classdb/indexedKey.js';
import { UNSET_CHAIN_BONE } from '../../../../godot/scene/skeletonModifier.js';
import type { ArrayEmptying } from '../../../../linter/droppedNestedWrites.js';
import type { RuleArm } from '../../../../linter/types.js';

const resolveBoneLeaf = declaredLeafResolver([
  'root_bone',
  'end_bone',
  'end_bone/direction',
  'end_bone/length',
]);

function boneSlot(path: string): string | null {
  const leaf = resolveBoneLeaf(path);
  return leaf === 'root_bone' || leaf === 'end_bone' ? leaf : null;
}

/**
 * Properties apply before the node has a parent, so `get_skeleton()` is null there. `at` cites the emptying.
 * @canonical The bone lines that empty the joints of a SkeletonModifier3D setting
 */
export function emptiedByBones(at: string, arm: RuleArm): ArrayEmptying {
  return {
    slotOf: boneSlot,
    initial: UNSET_CHAIN_BONE,
    line: 'a root_bone or end_bone line',
    effect: `Their setters call set_joint_count(p_index, 0) while the node has no Skeleton3D (${at})`,
    arm,
  };
}
