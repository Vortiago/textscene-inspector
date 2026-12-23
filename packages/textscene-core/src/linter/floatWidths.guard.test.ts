import { describe, expect, it } from 'vitest';
import type { SetterEnd } from '../godot/classdb/setterEnd.js';
import { propertyFloatWidth } from '../godot/classdb/propertyFloatWidth.js';
import type { PropertyValidator } from './propertyValidator.js';
import { everyValidator } from './testing/registryPopulation.js';
import './index.js'; // side-effect: every slice registers its validators

interface BoundEnd {
  side: 'min' | 'max';
  at: number;
  exclusive: boolean;
}

function endsOf({ bounds }: PropertyValidator): BoundEnd[] {
  const { min, max, enforcedMin, enforcedMax } = bounds ?? {};
  const setterEnd = (side: BoundEnd['side'], end?: SetterEnd) =>
    end === undefined ? [] : [{ side, at: end.at, exclusive: end.exclusive ?? false }];
  const hintEnd = (side: BoundEnd['side'], at?: number) =>
    setterEnd(side, at === undefined ? undefined : { at });
  return [
    ...hintEnd('min', min),
    ...hintEnd('max', max),
    ...setterEnd('min', enforcedMin),
    ...setterEnd('max', enforcedMax),
  ];
}

/** A double past `end`, or inside an exclusive one, that float32 rounds onto it. */
function unresolvedByFloat32({ side, at, exclusive }: BoundEnd): number {
  const gap = at === 0 ? 1e-46 : Math.abs(at) * 1e-12;
  return (side === 'min') === exclusive ? at + gap : at - gap;
}

const boundedFloats = everyValidator(
  (v) => v.bounds !== undefined && !v.intSlot && /^(float|radians)/.test(v.accepts ?? ''),
  { atLeast: 2000 }
).map((slot) => ({ ...slot, width: propertyFloatWidth(slot.nodeType, slot.key) }));

// A check without `atWidth`, a hand-written one or a wrapper, keeps its first width on every slot.
describe('each bounded float check compares at the width its setter takes', () => {
  it('has slots of each width to ask about', () => {
    expect(boundedFloats.length).toBeGreaterThan(500);
    expect(boundedFloats.filter(({ width }) => width === 'float64').length).toBeGreaterThan(30);
  });

  it('reads a number that float32 rounds onto an end as that end, unless the setter takes a double', () => {
    const wrong = boundedFloats.flatMap(({ label, key, validator, width }) => {
      const severityOf = (value: number) => validator(key, String(value), 1)?.severity;
      return endsOf(validator)
        .map((end) => ({ end, value: unresolvedByFloat32(end) }))
        .filter(({ end, value }) => (severityOf(value) === severityOf(end.at)) !== (width === 'float32'))
        .map(({ end, value }) => `${label} ${end.side} ${end.at}, at ${value}`);
    });
    expect(wrong).toEqual([]);
  });
});
