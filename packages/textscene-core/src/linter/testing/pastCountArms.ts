import { resourceRuleRegistry } from '../ResourceRuleRegistry.js';
import { ruleRegistry } from '../RuleRegistry.js';
import type { IndexedFamily } from '../../godot/classdb/indexedFamily.js';

/** The rule arms of `family`'s owner grounded at the line that decides its out-of-bounds policy. */
export const pastCountArmsOf = (family: IndexedFamily) =>
  [
    ...ruleRegistry.getRulesForNodeType(family.owner),
    ...resourceRuleRegistry.getRulesForResourceType(family.owner),
  ]
    .flatMap((rule) => rule.meta.emits ?? [])
    .filter((arm) => arm.grounding.kind === 'engine' && arm.grounding.at === family.outOfBounds.at);
