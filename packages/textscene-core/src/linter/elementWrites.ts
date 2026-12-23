import { familyKeyRegex, type CountedFamily } from '../godot/classdb/indexedFamily.js';
import { stringToInt } from '../godot/string/string.js';
import { ruleInt } from '../godot/variant/intSlots.js';
import { propertyWrites } from '../parser/overridePropertyWrites.js';

/** One line that writes below an element, such as `settings/0/joint_count = 2`. */
export interface ElementWrite {
  readonly key: string;
  readonly value: string;
  /** The index of the element, as the key spells it. */
  readonly elementText: string;
  /** The key after the index. */
  readonly path: string;
  /** Whether the element keeps the write: not where it does not exist yet, is cut later, or refuses it. */
  readonly lands: boolean;
}

/** The writes below each element, in file order. */
export type ElementWrites = ReadonlyMap<number, readonly ElementWrite[]>;

/** @canonical The writes below each element that a counted family ends with */
export function elementWrites(
  properties: Readonly<Record<string, string>>,
  family: CountedFamily
): ElementWrites {
  const elementKey = familyKeyRegex(family, '/(.+)$');
  const elements = new Map<number, ElementWrite[]>();
  let length = 0;
  for (const [key, value] of propertyWrites(properties)) {
    if (key === family.countKey.key) {
      // The validator reports a count that no rule can read, so each element exists until the next count.
      const count = ruleInt(value) ?? Infinity;
      // bone_twist_disperser_3d.cpp:650, ik_modifier_3d.h:98, spring_bone_simulator_3d.cpp:841
      if (count < 0) continue;
      if (count < length) dropWritesFrom(elements, count);
      length = count;
      continue;
    }
    const [, elementText = '', path] = elementKey.exec(key) ?? [];
    const element = stringToInt(elementText);
    if (path === undefined || element < 0) continue;
    const writes = elements.get(element) ?? [];
    elements.set(element, writes);
    writes.push({ key, value, elementText, path, lands: element < length });
  }
  if (length === Infinity) return new Map();
  return new Map([...elements].filter(([element]) => element < length));
}

function dropWritesFrom(elements: Map<number, ElementWrite[]>, count: number): void {
  for (const [element, writes] of elements) {
    if (element < count) continue;
    elements.set(
      element,
      writes.map((write) => ({ ...write, lands: false }))
    );
  }
}
