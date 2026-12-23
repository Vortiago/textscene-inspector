import type { CountedFamily } from '../godot/classdb/indexedFamily.js';
import { firstSegment, indexedKeyRegex } from '../godot/classdb/indexedKey.js';
import { stringToInt } from '../godot/string/string.js';
import { ruleInt } from '../godot/variant/intSlots.js';
import { fileInt32Argument } from '../godot/variant/variantParser.js';
import type { RawNode } from '../parser/types.js';
import { elementWrites, type ElementWrite, type ElementWrites } from './elementWrites.js';
import { listWrittenIndices } from './reportedIndices.js';
import { armDiagnostic } from './ruleArms.js';
import type { Diagnostic, RuleArm } from './types.js';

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
  /** Whether the write of `leaf` reaches that test. */
  readonly reachesTest: (leaf: string) => boolean;
  readonly emptying?: ArrayEmptying;
}

/** Each write as `<element>/<index>` in the text of its key, with the pair Godot stores. */
type NestedWrites = Map<string, readonly [number, number]>;

/** Why the array holds no such write: past its last count, above the count it needs, cut, or emptied. */
type NestedFault = 'past' | 'early' | 'cut' | 'emptied';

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
  /** By key: each count that Godot drops below the last one that reaches the setter. */
  private readonly droppedCounts = new Map<string, number>();
  private length = 0;
  private readonly slots = new Map<string, number>();

  resize(count: number): void {
    this.droppedCounts.clear();
    if (count < 0) return;
    for (const write of this.writes.values()) if (write.indices[1] >= count) write.lostTo ??= 'cut';
    this.lastCount = count;
    this.length = count;
  }

  dropCount(key: string, count: number): void {
    this.droppedCounts.set(key, count);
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
    const [, index] = indices;
    if (index < this.lastCount || lostTo === 'cut') return lostTo;
    // The report on a dropped count owns each write that only this count makes room for.
    return [...this.droppedCounts.values()].some((count) => index < count) ? null : 'past';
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
    if (firstSegment(path) === countLeaf) {
      // The validator reports a count that no rule can read, so the array takes each write.
      const count = ruleInt(value) ?? Infinity;
      if (lands) array.resize(count);
      else array.dropCount(key, count);
    }
    if (!lands) continue;

    const slot = emptying?.slotOf(path);
    const slotValue = slot ? fileInt32Argument(value) : undefined;
    if (emptying && slot && slotValue !== undefined) array.setSlot(slot, slotValue, emptying.initial);

    const nested = nestedPath.exec(path);
    if (!nested) continue;
    const [, indexText = '', leaf = ''] = nested;
    const nestedIndex = stringToInt(indexText);
    if (nestedIndex >= 0 && reachesTest(leaf))
      array.write(key, `${elementText}/${indexText}`, [index, nestedIndex]);
  }
  return array;
}

function droppedNestedWrites(
  elements: ElementWrites,
  nested: NestedArray
): Record<NestedFault, NestedWrites> {
  const { family, segment } = nested;
  const nestedPath = indexedKeyRegex(`^${segment}(?:/(#)(?:/(.*))?)?$`, family.indexParse);
  const dropped: Record<NestedFault, NestedWrites> = {
    past: new Map(),
    early: new Map(),
    cut: new Map(),
    emptied: new Map(),
  };
  for (const [index, writes] of elements) {
    const array = replayedArray(index, writes, nested, nestedPath);
    for (const write of array.writes.values()) {
      const fault = array.faultOf(write);
      if (fault) dropped[fault].set(write.text, write.indices);
    }
  }
  return dropped;
}

/** @canonical The diagnostics for the writes an array inside a counted family drops: past its count, above it, cut, or emptied */
export function droppedNestedWriteReport(
  node: RawNode,
  nested: NestedArray,
  arm: RuleArm,
  elements = elementWrites(node.rawProperties, nested.family)
): Diagnostic[] {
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
  const { past, early, cut, emptied } = droppedNestedWrites(elements, nested);
  return [
    ...report(past, `past their own ${countLeaf}`, refusal),
    ...report(early, `above the ${countLeaf} that sizes their array`, refusal),
    ...report(cut, `above a lower ${countLeaf}`, 'That line cuts the end of their array'),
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
