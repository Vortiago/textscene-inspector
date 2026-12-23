import type { Diagnostic, RuleArm } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import type { CountedFamily } from '../../../../godot/classdb/indexedFamily.js';
import { droppedByIndexGuard, droppedWriteReport } from '../../../../linter/droppedWrites.js';

/**
 * @canonical Report the writes a SkeletonModifier3D family drops, from the class whose `_set` refuses first
 */
export function droppedSettingReport(node: RawNode, family: CountedFamily, arm: RuleArm): Diagnostic[] {
  const array = family.prefix.slice(0, -1);
  const noun = array.slice(0, -1);
  return droppedWriteReport(node, droppedByIndexGuard(family, noun, array), arm);
}
