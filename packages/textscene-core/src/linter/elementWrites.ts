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
  /** Whether Godot takes the write. It drops one where the element does not exist yet. */
  readonly lands: boolean;
}

/** The writes below each element, in file order. */
export type ElementWrites = ReadonlyMap<number, readonly ElementWrite[]>;

/** @canonical The writes below each element that a counted family ends with, none from before a cut of the element */
export function elementWrites(
  properties: Readonly<Record<string, string>>,
  family: CountedFamily
): ElementWrites {
  const elementKey = familyKeyRegex(family, '/(.+)$');
  const elements = new Map<number, ElementWrite[]>();
  let length = 0;
  for (const [key, value] of propertyWrites(properties)) {
    if (key === family.countKey.key) {
      const count = ruleInt(value);
      // The validator of the count reports it, and no rule knows the length it leaves.
      if (count === null) return new Map();
      // bone_twist_disperser_3d.cpp:650, ik_modifier_3d.h:98, spring_bone_simulator_3d.cpp:841
      if (count < 0) continue;
      if (count < length) cutElements(elements, count);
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
  cutElements(elements, length);
  return elements;
}

function cutElements(elements: Map<number, ElementWrite[]>, length: number): void {
  for (const element of elements.keys()) if (element >= length) elements.delete(element);
}
