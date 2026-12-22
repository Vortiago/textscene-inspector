import { familyKeyRegex, type CountedFamily } from '../godot/classdb/indexedFamily.js';
import { stringToInt } from '../godot/string/string.js';
import { ruleCount } from '../godot/variant/intSlots.js';
import type { RawNode } from '../parser/types.js';
import { listWrittenIndices } from './reportedIndices.js';
import { armDiagnostic } from './ruleArms.js';
import type { Diagnostic, RuleArm } from './types.js';

type Properties = Readonly<Record<string, string>>;

/** An array inside each element of a counted family, such as `settings/<i>/joints/<j>`. */
export interface NestedArray {
  readonly family: CountedFamily;
  /** The plural path segment that holds the array, such as `joints`. */
  readonly segment: string;
  /** The leaf of an element that sizes its array, such as `joint_count`. */
  readonly countLeaf: string;
  /** The test in the engine that refuses the index, as a clause with its cite. */
  readonly refusal: string;
  /** Whether the write of `leaf` in the array of `element` reaches that test. */
  readonly reachesTest: (leaf: string, element: number) => boolean;
}

/** Each write as `<element>/<index>` in the text of its key, with the pair Godot stores. */
type NestedWrites = Map<string, readonly [number, number]>;

const singular = (plural: string): string => plural.slice(0, -1);

function countKeyRegex({ family, countLeaf }: NestedArray): RegExp {
  return familyKeyRegex(family, `/${countLeaf}(?:/|$)`);
}

/** The length each array ends with, by its element. A count its validator refuses sizes nothing. */
function nestedLengths(properties: Properties, nested: NestedArray): Map<number, number> {
  const countKey = countKeyRegex(nested);
  const lengths = new Map<number, number>();
  for (const [key, value] of Object.entries(properties)) {
    const sizing = countKey.exec(key);
    const length = sizing ? ruleCount(value) : null;
    if (length !== null) lengths.set(stringToInt(sizing![1]!), length);
  }
  return lengths;
}

/** The writes past their array, and those its count line stands below. */
function droppedNestedWrites(
  properties: Properties,
  nested: NestedArray,
  elementCount: number
): { past: NestedWrites; early: NestedWrites } {
  const { family, segment, reachesTest } = nested;
  const countKey = countKeyRegex(nested);
  const writeKey = familyKeyRegex(family, `/${segment}(?:/(#)(?:/(.*))?)?$`);
  const lengths = nestedLengths(properties, nested);
  const past: NestedWrites = new Map();
  const early: NestedWrites = new Map();
  const sizedElements = new Set<number>();
  let hasElements = false;

  for (const key of Object.keys(properties)) {
    if (key === family.countKey.key) hasElements = true;
    const sizing = countKey.exec(key);
    if (sizing) sizedElements.add(stringToInt(sizing[1]!));

    const write = hasElements ? writeKey.exec(key) : null;
    if (!write) continue;
    const [, elementText = '', indexText = '', leaf = ''] = write;
    const element = stringToInt(elementText);
    const index = stringToInt(indexText);
    if (element < 0 || element >= elementCount || index < 0 || !reachesTest(leaf, element)) continue;

    const isPast = index >= (lengths.get(element) ?? 0);
    if (isPast || !sizedElements.has(element))
      (isPast ? past : early).set(`${elementText}/${indexText}`, [element, index]);
  }
  return { past, early };
}

/** @canonical The diagnostics for the writes an array inside a counted family drops: past its count, or above the count */
export function droppedNestedWriteReport(node: RawNode, nested: NestedArray, arm: RuleArm): Diagnostic[] {
  const { family, segment, countLeaf, refusal } = nested;
  const elementCount = ruleCount(node.rawProperties[family.countKey.key]);
  if (elementCount === null) return [];
  const noun = singular(segment);
  const elementNoun = singular(family.prefix.slice(0, -1));
  const report = (writes: NestedWrites, fault: string): Diagnostic[] => {
    if (writes.size === 0) return [];
    const message =
      `${family.owner} ${noun}(s) ${listWrittenIndices(writes)} (${elementNoun}/${noun}) stand ${fault}. ` +
      `${refusal}, so these ${family.prefix}<i>/${segment}/<j>/… values are dropped on load.`;
    return [armDiagnostic(arm, node, message)];
  };
  const { past, early } = droppedNestedWrites(node.rawProperties, nested, elementCount);
  return [
    ...report(past, `past their own ${countLeaf}`),
    ...report(early, `above the ${countLeaf} that sizes their array`),
  ];
}
