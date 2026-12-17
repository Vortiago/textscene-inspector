import type { Diagnostic, RuleArm } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { pastCountDiagnostic } from '../../../../linter/reportedIndices.js';
import type { IndexedFamily } from '../../../../godot/classdb/indexedFamily.js';

/** @canonical The rule arm that reports a SkeletonModifier3D family's writes at or past its count */
export function pastCountArm(family: IndexedFamily, ruleName: string): RuleArm {
  return { severity: 'error', ruleName, grounding: { kind: 'engine', at: family.outOfBounds.at } };
}

/**
 * @canonical Report a SkeletonModifier3D family's writes at or past its count, from the class whose `_set` refuses first
 */
export function pastCountReport(node: RawNode, family: IndexedFamily, arm: RuleArm): Diagnostic[] {
  const { owner, prefix, countKey, outOfBounds } = family;
  if (countKey.key === null) throw new Error(`expected a count key on ${owner} ${prefix}, found none`);
  const array = prefix.slice(0, -1);
  const noun = array.slice(0, -1);
  return pastCountDiagnostic(
    node,
    family,
    arm,
    (indices, count) => `${owner} ${noun} index(es) ${indices} fall outside ${countKey.key} (${count}).`,
    `${owner}::_set opens with ERR_FAIL_INDEX_V(which, ${array}.size(), false) (${outOfBounds.at}), ` +
      `so no setter runs and these ${prefix}<i>/… values are silently dropped on load.`
  );
}
