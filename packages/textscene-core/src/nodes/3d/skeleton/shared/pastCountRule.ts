import type { LintRule } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { armEmits, type RuleArm } from '../../../../linter/ruleArms.js';
import { pastCountDiagnostic } from '../../../../linter/reportedIndices.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import type { IndexedFamily } from '../../../../godot/classdb/indexedFamily.js';

/**
 * @canonical Register the past-count rule of a SkeletonModifier3D family, on the class whose `_set` refuses first
 */
export function registerPastCountRule(family: IndexedFamily): void {
  const { owner, prefix, countKey, outOfBounds } = family;
  if (countKey.key === null) throw new Error(`expected a count key on ${owner} ${prefix}, found none`);
  const array = prefix.slice(0, -1);
  const noun = array.slice(0, -1);
  const arm: RuleArm = {
    severity: 'error',
    ruleName: `${owner.toLowerCase()}-${noun}-index-out-of-range`,
    grounding: { kind: 'engine', at: outOfBounds.at },
  };
  const dropReason =
    `${owner}::_set opens with ERR_FAIL_INDEX_V(which, ${array}.size(), false) (${outOfBounds.at}), ` +
    `so no setter runs and these ${prefix}<i>/… values are silently dropped on load.`;
  const rule: LintRule = {
    meta: {
      name: `valid-${owner.toLowerCase()}-${noun}-indices`,
      description: `Validates ${owner}'s ${prefix}<i>/… indices against ${countKey.key}`,
      category: 'validation',
      applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, owner),
      emits: armEmits({ pastCount: arm }),
    },
    check: ({ node }) =>
      pastCountDiagnostic(
        node,
        family,
        arm,
        (indices, count) => `${owner} ${noun} index(es) ${indices} fall outside ${countKey.key} (${count}).`,
        dropReason
      ),
  };
  ruleRegistry.register(rule);
}
