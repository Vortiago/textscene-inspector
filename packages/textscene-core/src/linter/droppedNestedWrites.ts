import type { CountedFamily } from '../godot/classdb/indexedFamily.js';
import { firstSegment, indexedKeyRegex } from '../godot/classdb/indexedKey.js';
import { stringToInt } from '../godot/string/string.js';
import { ruleInt } from '../godot/variant/intSlots.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import type { RawNode } from '../parser/types.js';
import { elementWrites, type ElementWrite } from './elementWrites.js';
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
  /** Cleared by a count that no rule can read, which its own validator reports. */
  private hasKnownLength = true;

  resize(count: number | null): void {
    if (count === null) this.hasKnownLength = false;
    if (count === null || count < 0) return;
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
    if (!this.hasKnownLength) return null;
    return indices[1] >= this.lastCount ? 'past' : lostTo;
  }
}

/** The array of the element at `index`, after each of its lines. */
function replayedArray(
  index: number,
  writes: readonly ElementWrite[],
  { countLeaf, reachesTest, emptying }: NestedArray,
  nestedPath: RegExp
): ReplayedArray {
  const array = new ReplayedArray();
  for (const { key, value, elementText, path, lands } of writes) {
    // The report on the elements owns a count that stands above their own count.
    if (firstSegment(path) === countLeaf) array.resize(ruleInt(value));
    if (!lands) continue;

    const slot = emptying?.slotOf(path);
    const slotValue = slot ? fileInt32Argument(value) : undefined;
    if (emptying && slot && slotValue !== undefined) array.setSlot(slot, slotValue, emptying.initial);

    const nested = nestedPath.exec(path);
    if (!nested) continue;
    const [, indexText = '', leaf = ''] = nested;
    const nestedIndex = stringToInt(indexText);
    if (nestedIndex >= 0 && reachesTest(leaf, key))
      array.write(key, `${elementText}/${indexText}`, [index, nestedIndex]);
  }
  return array;
}

function droppedNestedWrites(properties: Properties, nested: NestedArray): Record<NestedFault, NestedWrites> {
  const { family, segment } = nested;
  const nestedPath = indexedKeyRegex(`^${segment}(?:/(#)(?:/(.*))?)?$`, family.indexParse);
  const dropped: Record<NestedFault, NestedWrites> = {
    past: new Map(),
    early: new Map(),
    emptied: new Map(),
  };
  for (const [index, writes] of elementWrites(properties, family)) {
    const array = replayedArray(index, writes, nested, nestedPath);
    for (const write of array.writes.values()) {
      const fault = array.faultOf(write);
      if (fault) dropped[fault].set(write.text, write.indices);
    }
  }
  return dropped;
}

/** @canonical The diagnostics for the writes an array inside a counted family drops: past its count, above it, or emptied */
export function droppedNestedWriteReport(node: RawNode, nested: NestedArray, arm: RuleArm): Diagnostic[] {
  const { family, segment, countLeaf, refusal, emptying } = nested;
  const noun = singular(segment);
  const elementNoun = singular(family.prefix.slice(0, -1));
  const report = (writes: NestedWrites, fault: string, reason: string, faultArm = arm): Diagnostic[] => {
    if (writes.size === 0) return [];
    const message =
      `${family.owner} ${noun}(s) ${listWrittenIndices(writes)} (${elementNoun}/${noun}) stand ${fault}. ` +
      `${reason}, so these ${family.prefix}<i>/${segment}/<j>/… values are dropped on load.`;
    return [armDiagnostic(faultArm, node, message)];
  };
  const { past, early, emptied } = droppedNestedWrites(node.rawProperties, nested);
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
