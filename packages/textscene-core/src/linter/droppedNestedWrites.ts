import { familyKeyRegex, type CountedFamily } from '../godot/classdb/indexedFamily.js';
import { firstSegment, indexedKeyRegex } from '../godot/classdb/indexedKey.js';
import { stringToInt } from '../godot/string/string.js';
import { ruleCount, ruleInt } from '../godot/variant/intSlots.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import { propertyWrites } from '../parser/overridePropertyWrites.js';
import type { RawNode } from '../parser/types.js';
import { listWrittenIndices } from './reportedIndices.js';
import { armDiagnostic } from './ruleArms.js';
import type { Diagnostic, RuleArm } from './types.js';

type Properties = Readonly<Record<string, string>>;

/** The properties of an element whose setters empty its array, each where it changes the value it holds. */
export interface ArrayEmptying {
  /** The property that a path below an element sets, or null where it is none of these. */
  readonly slotOf: (path: string) => string | null;
  /** The value each property starts with. */
  readonly initial: number;
  /** The line that sets one, as a message names it. */
  readonly line: string;
  /** What the setters do, as a clause with its cite. */
  readonly effect: string;
  readonly arm: RuleArm;
}

/** An array inside each element of a counted family, such as `settings/<i>/joints/<j>`. */
export interface NestedArray {
  readonly family: CountedFamily;
  /** The plural path segment that holds the array, such as `joints`. */
  readonly segment: string;
  /** The leaf of an element that sizes its array, such as `joint_count`. */
  readonly countLeaf: string;
  /** The test in the engine that refuses the index, as a clause with its cite. */
  readonly refusal: string;
  /** Whether the write of `leaf`, at the property `key`, reaches that test. */
  readonly reachesTest: (leaf: string, key: string) => boolean;
  readonly emptying?: ArrayEmptying;
}

/** Each write as `<element>/<index>` in the text of its key, with the pair Godot stores. */
type NestedWrites = Map<string, readonly [number, number]>;

/** Why the array holds no such write: past its last count, above the count it needs, or emptied. */
type NestedFault = 'past' | 'early' | 'emptied';

interface NestedWrite {
  readonly text: string;
  readonly indices: readonly [number, number];
  lostTo: NestedFault | null;
}

const singular = (plural: string): string => plural.slice(0, -1);

/** The array of one element, as the lines replayed so far leave it. */
class ReplayedArray {
  /** By key, so a later write of a key replaces its earlier one. */
  readonly writes = new Map<string, NestedWrite>();
  private lastCount = 0;
  private length = 0;
  private readonly slots = new Map<string, number>();

  resize(count: number): void {
    for (const write of this.writes.values()) if (write.indices[1] >= count) write.lostTo ??= 'early';
    this.lastCount = count;
    this.length = count;
  }

  setSlot(slot: string, value: number, initial: number): void {
    if (value === (this.slots.get(slot) ?? initial)) return;
    this.slots.set(slot, value);
    for (const write of this.writes.values()) write.lostTo ??= 'emptied';
    this.length = 0;
  }

  write(key: string, text: string, indices: readonly [number, number]): void {
    const refusal = indices[1] < this.lastCount ? 'emptied' : 'early';
    this.writes.set(key, { text, indices, lostTo: indices[1] < this.length ? null : refusal });
  }

  faultOf({ indices, lostTo }: NestedWrite): NestedFault | null {
    return indices[1] >= this.lastCount ? 'past' : lostTo;
  }
}

/** The array of each element that a write reaches, after the whole file. */
function replayedArrays(
  properties: Properties,
  { family, segment, countLeaf, reachesTest, emptying }: NestedArray,
  elementCount: number
): Iterable<ReplayedArray> {
  const elementKey = familyKeyRegex(family, '/(.+)$');
  const nestedPath = indexedKeyRegex(`^${segment}(?:/(#)(?:/(.*))?)?$`, family.indexParse);
  const arrays = new Map<number, ReplayedArray>();
  let length = 0;
  const resizeElements = (value: string): void => {
    const count = ruleInt(value);
    if (count === null || count < 0) return;
    length = count;
    for (const [element, array] of arrays) if (element >= length) array.writes.clear();
  };

  for (const [key, value] of propertyWrites(properties)) {
    if (key === family.countKey.key) resizeElements(value);
    const [, elementText = '', path] = elementKey.exec(key) ?? [];
    if (path === undefined) continue;
    const element = stringToInt(elementText);
    if (element < 0 || element >= elementCount) continue;
    const array = arrays.get(element) ?? new ReplayedArray();
    arrays.set(element, array);

    // The report on the elements owns each write where their own array is too short.
    const count = firstSegment(path) === countLeaf ? ruleInt(value) : null;
    if (count !== null && count >= 0) array.resize(count);
    if (element >= length) continue;

    const slot = emptying?.slotOf(path);
    const slotValue = slot ? fileInt32Argument(value) : undefined;
    if (emptying && slot && slotValue !== undefined) array.setSlot(slot, slotValue, emptying.initial);

    const nested = nestedPath.exec(path);
    if (!nested) continue;
    const [, indexText = '', leaf = ''] = nested;
    const index = stringToInt(indexText);
    if (index >= 0 && reachesTest(leaf, key))
      array.write(key, `${elementText}/${indexText}`, [element, index]);
  }
  return arrays.values();
}

function droppedNestedWrites(
  properties: Properties,
  nested: NestedArray,
  elementCount: number
): Record<NestedFault, NestedWrites> {
  const dropped: Record<NestedFault, NestedWrites> = {
    past: new Map(),
    early: new Map(),
    emptied: new Map(),
  };
  for (const array of replayedArrays(properties, nested, elementCount))
    for (const write of array.writes.values()) {
      const fault = array.faultOf(write);
      if (fault) dropped[fault].set(write.text, write.indices);
    }
  return dropped;
}

/** @canonical The diagnostics for the writes an array inside a counted family drops: past its count, above it, or emptied */
export function droppedNestedWriteReport(node: RawNode, nested: NestedArray, arm: RuleArm): Diagnostic[] {
  const { family, segment, countLeaf, refusal, emptying } = nested;
  const elementCount = ruleCount(node.rawProperties[family.countKey.key]);
  if (elementCount === null) return [];
  const noun = singular(segment);
  const elementNoun = singular(family.prefix.slice(0, -1));
  const report = (writes: NestedWrites, fault: string, reason: string, faultArm = arm): Diagnostic[] => {
    if (writes.size === 0) return [];
    const message =
      `${family.owner} ${noun}(s) ${listWrittenIndices(writes)} (${elementNoun}/${noun}) stand ${fault}. ` +
      `${reason}, so these ${family.prefix}<i>/${segment}/<j>/… values are dropped on load.`;
    return [armDiagnostic(faultArm, node, message)];
  };
  const { past, early, emptied } = droppedNestedWrites(node.rawProperties, nested, elementCount);
  return [
    ...report(past, `past their own ${countLeaf}`, refusal),
    ...report(early, `above the ${countLeaf} that sizes their array`, refusal),
    ...(emptying
      ? report(
          emptied,
          `in an array that ${emptying.line} below ${countLeaf} empties`,
          emptying.effect,
          emptying.arm
        )
      : []),
  ];
}
