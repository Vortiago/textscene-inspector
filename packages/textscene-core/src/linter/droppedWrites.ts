import type { CountedFamily, IndexedFamily } from '../godot/classdb/indexedFamily.js';
import { visitIndexedKey } from '../godot/classdb/indexedKey.js';
import { ruleInt } from '../godot/variant/intSlots.js';
import { visitCountedWrites } from '../parser/countedWrites.js';
import type { RawNode } from '../parser/types.js';
import type { ResourceRule } from './ResourceRuleRegistry.js';
import { listWrittenIndices } from './reportedIndices.js';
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

/** The property that sets the length of a family's array. */
export interface ArrayLength {
  readonly key: string;
  /** The length a write of `value` leaves, or null for a value that no rule can read as a length. */
  readonly after: (value: string, length: number) => number | null;
}

interface DroppedWrite {
  readonly indexText: string;
  readonly index: number;
  /** Whether the array held it until a lower count. Not known below a length that no rule can read. */
  readonly isCut: boolean;
}

type Indices = ReadonlyMap<string, number>;

/** The writes the array does not hold after the file, by index text, and the length it ends with. */
interface DroppedWrites {
  readonly length: number;
  readonly past: Indices;
  readonly early: Indices;
  readonly cut: Indices;
}

function droppedWrites(
  properties: Properties,
  { prefix, indexParse }: IndexedFamily,
  { key, after }: ArrayLength
): DroppedWrites {
  const dropped = new Map<string, DroppedWrite>();
  const length = visitCountedWrites(
    properties,
    key,
    (written, value, keptBelow, lengthAtLine) =>
      visitIndexedKey(written, value, prefix, indexParse, (_key, indexText, index) => {
        if (index < keptBelow) dropped.delete(written);
        else
          dropped.set(written, {
            indexText,
            index,
            isCut: lengthAtLine !== Infinity && index < lengthAtLine,
          });
      }),
    // The validator reports a count that no rule can read, so the array takes each write.
    (value, before) => after(value, before) ?? Infinity
  );
  const indicesWhere = (test: (write: DroppedWrite) => boolean): Indices =>
    new Map([...dropped.values()].filter(test).map(({ indexText, index }) => [indexText, index]));
  return {
    length,
    past: indicesWhere(({ index, isCut }) => index >= length && !isCut),
    early: indicesWhere(({ index, isCut }) => index < length && !isCut),
    cut: indicesWhere(({ isCut }) => isCut),
  };
}

/** @canonical The messages for the writes a hand-rolled `_set` drops: past its array, above the array's length, or cut by a lower one */
export function droppedWriteMessages(
  { family, noun, refusal }: DroppingFamily,
  properties: Properties,
  arrayLength: ArrayLength
): string[] {
  const { key } = arrayLength;
  const { length, past, early, cut } = droppedWrites(properties, family, arrayLength);
  const report = (indices: Indices, fault: string, reason = refusal): string[] => {
    if (indices.size === 0) return [];
    return [
      `${family.owner} ${noun} index(es) ${listWrittenIndices(indices)} ${fault}. ${reason}, ` +
        `so these ${family.prefix}<i>/… values are dropped on load.`,
    ];
  };
  return [
    ...report(past, `fall outside the length ${length} that ${key} sets`),
    ...report(early, `stand above ${key} in the file, where the array is too short`),
    ...report(cut, `stand above a lower ${key}`, 'That line cuts the end of the array'),
  ];
}

// item_list.cpp:527, popup_menu.cpp:2698, file_dialog.cpp:2039, tab_bar.cpp:745, option_button.cpp:310
function lengthAfterCount(value: string, length: number): number | null {
  const count = ruleInt(value);
  return count !== null && count < 0 ? length : count;
}

function countedWriteMessages(dropping: DroppingFamily<CountedFamily>, properties: Properties): string[] {
  const { key } = dropping.family.countKey;
  return droppedWriteMessages(dropping, properties, { key, after: lengthAfterCount });
}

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

/** @canonical The diagnostics for the writes a counted family of `node` drops: past its count, above the count key, or cut by a lower count */
export function droppedWriteReport(
  node: RawNode,
  dropping: DroppingFamily<CountedFamily>,
  arm: RuleArm
): Diagnostic[] {
  return countedWriteMessages(dropping, node.rawProperties).map((message) =>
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
      description: `Reports each ${family.prefix}<i>/… write a ${family.owner} drops: outside ${key}, above it, or cut by a lower one`,
      resourceType: family.owner,
      emits: armEmits(arms),
    },
    check: (data) =>
      countedWriteMessages(dropping, data).map((message) => ({
        arm: arms.indexOutOfRange,
        property: key,
        message,
      })),
  };
}
