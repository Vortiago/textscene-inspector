import type { IndexedFamily } from '../godot/classdb/indexedFamily.js';
import { ruleCount } from '../godot/variant/intSlots.js';
import type { RawNode } from '../parser/types.js';
import type { ResourceRule } from './ResourceRuleRegistry.js';
import { listWrittenIndices, writesPastCount } from './reportedIndices.js';
import { armDiagnostic, armEmits, pastCountArm, type RuleArms } from './ruleArms.js';
import type { Diagnostic, RuleArm } from './types.js';

type Properties = Readonly<Record<string, string>>;

/** A family whose own `_set` drops a write outside its array, as a message describes it. */
export interface DroppingFamily<F extends IndexedFamily = IndexedFamily> {
  readonly family: F;
  /** What one element is, such as `bind`. */
  readonly noun: string;
  /** The test in the engine that refuses the index, as a clause with its cite. */
  readonly refusal: string;
}

/** The property that sets the length of a family's array, and the length it sets. */
export interface ArrayLength {
  readonly key: string;
  readonly length: number;
}

function propertiesAbove(properties: Properties, key: string): Properties {
  const entries = Object.entries(properties);
  const at = entries.findIndex(([name]) => name === key);
  return Object.fromEntries(entries.slice(0, Math.max(at, 0)));
}

/** The writes the array would hold but for the file order: each lands while the array is still empty. */
function earlyWrites(
  properties: Properties,
  family: IndexedFamily,
  { key, length }: ArrayLength
): Map<string, number> {
  const intoEmptyArray = writesPastCount(propertiesAbove(properties, key), family, 0);
  return new Map([...(intoEmptyArray?.offending ?? [])].filter(([, index]) => index < length));
}

/** @canonical The messages for the writes a hand-rolled `_set` drops: past its array, or above the array's length */
export function droppedWriteMessages(
  { family, noun, refusal }: DroppingFamily,
  properties: Properties,
  arrayLength: ArrayLength
): string[] {
  const { key, length } = arrayLength;
  const report = (indices: ReadonlyMap<string, number>, fault: string): string =>
    `${family.owner} ${noun} index(es) ${listWrittenIndices(indices)} ${fault}. ${refusal}, ` +
    `so these ${family.prefix}<i>/… values are dropped on load.`;

  const past = writesPastCount(properties, family, length);
  const early = earlyWrites(properties, family, arrayLength);
  return [
    ...(past ? [report(past.offending, `fall outside the length ${length} that ${key} sets`)] : []),
    ...(early.size > 0 ? [report(early, `stand above ${key} in the file, where the array is empty`)] : []),
  ];
}

/** A family whose length a property of its own object sets. */
export type CountedFamily = IndexedFamily & { readonly countKey: { readonly key: string } };

const HELPER_REFUSAL =
  'PropertyListHelper::_get_property returns null for an index at or past the array length (property_list_helper.cpp:58)';

/** @canonical A family that its owner's `PropertyListHelper` drops outside the array */
export function droppedByHelper<F extends IndexedFamily>(family: F, noun: string): DroppingFamily<F> {
  return { family, noun, refusal: HELPER_REFUSAL };
}

/** @canonical The items that a button forwards to its popup, whose `PropertyListHelper` drops them outside the array */
export function droppedByPopup<F extends IndexedFamily>(family: F, popup: string): DroppingFamily<F> {
  const refusal = `${family.owner} forwards the write to ${popup}, whose ${HELPER_REFUSAL}`;
  return { family, noun: 'item', refusal };
}

/** @canonical A family whose `_set` opens with an index guard on `array`, the engine's name for the list */
export function droppedByIndexGuard<F extends IndexedFamily>(
  family: F,
  noun: string,
  array: string
): DroppingFamily<F> {
  const { owner, outOfBounds } = family;
  const guard = `ERR_FAIL_INDEX_V(which, ${array}.size(), false)`;
  return { family, noun, refusal: `${owner}::_set opens with ${guard} (${outOfBounds.at})` };
}

/** @canonical The diagnostics for the writes a counted family of `node` drops: past its count, or above the count key */
export function droppedWriteReport(
  node: RawNode,
  dropping: DroppingFamily<CountedFamily>,
  arm: RuleArm
): Diagnostic[] {
  const { key } = dropping.family.countKey;
  const length = ruleCount(node.rawProperties[key]);
  if (length === null) return [];
  return droppedWriteMessages(dropping, node.rawProperties, { key, length }).map((message) =>
    armDiagnostic(arm, node, message)
  );
}

/** @canonical The Resource rule of a hand-rolled family that its section counts, reported on the count's line */
export function droppedWriteRule(dropping: DroppingFamily<CountedFamily>, ruleName: string): ResourceRule {
  const { family } = dropping;
  const { key } = family.countKey;
  const arms = { indexOutOfRange: pastCountArm(family, ruleName) } as const satisfies RuleArms<string>;
  return {
    meta: {
      name: `valid-${family.owner.toLowerCase()}`,
      description: `Reports each ${family.prefix}<i>/… write a ${family.owner} drops: outside ${key}, or above it`,
      resourceType: family.owner,
      emits: armEmits(arms),
    },
    check(data) {
      const length = ruleCount(data[key]);
      if (length === null) return [];
      return droppedWriteMessages(dropping, data, { key, length }).map((message) => ({
        arm: arms.indexOutOfRange,
        property: key,
        message,
      }));
    },
  };
}
