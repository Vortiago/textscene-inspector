import { describe, expect, it } from 'vitest';
import { propertyFloatWidth } from '../godot/classdb/propertyFloatWidth.js';
import type { PropertyValidator } from './propertyValidator.js';
import { everyValidator } from './testing/registryPopulation.js';
import './index.js'; // side-effect: every slice registers its validators

interface BoundEnd {
  side: 'min' | 'max';
  at: number;
  exclusive: boolean;
}

/** The ends a value can cross, the outer one of each side first. */
function endsOf({ bounds }: PropertyValidator): BoundEnd[] {
  const { min, max, enforcedMin, enforcedMax } = bounds ?? {};
  const inclusive = (side: BoundEnd['side'], at?: number) =>
    at === undefined ? [] : [{ side, at, exclusive: false }];
  const setter = (side: BoundEnd['side'], end?: { at: number; exclusive?: boolean }) =>
    end === undefined ? [] : [{ side, at: end.at, exclusive: end.exclusive ?? false }];
  return [
    ...inclusive('min', min),
    ...inclusive('max', max),
    ...setter('min', enforcedMin),
    ...setter('max', enforcedMax),
  ];
}

/** A double past `end`, or inside an exclusive one, that float32 rounds onto it. */
function unresolvedByFloat32({ side, at, exclusive }: BoundEnd): number {
  const gap = at === 0 ? 1e-46 : Math.abs(at) * 1e-12;
  return (side === 'min') === exclusive ? at + gap : at - gap;
}

function severityOf(validator: PropertyValidator, key: string, value: number): string | undefined {
  return validator(key, String(value), 1)?.severity;
}

/** Whether the setter refuses the number the hint's end states, as `aspect_ratio` refuses its hint's 0. */
function isSetterEndExclusive({ bounds }: PropertyValidator, { side, at }: BoundEnd): boolean {
  const setterEnd = side === 'min' ? bounds?.enforcedMin : bounds?.enforcedMax;
  return setterEnd?.exclusive === true && setterEnd.at === at;
}

/** Whether `end` reports its own number as if it were past `end`. */
function crossesItsOwnEnd(validator: PropertyValidator, key: string, end: BoundEnd): boolean {
  // Ten float32 steps inside, or nearly: too near to cross another end.
  const gap = end.at === 0 ? 1e-30 : Math.abs(end.at) * 1e-6;
  const inside = end.side === 'min' ? end.at + gap : end.at - gap;
  return severityOf(validator, key, end.at) !== severityOf(validator, key, inside);
}

/** The scalar float slots with a bound, and the vector slots, whose components are always `real_t`. */
const scalars = everyValidator(
  (v) => v.bounds !== undefined && !v.intSlot && /^(float|radians)/.test(v.accepts ?? ''),
  { atLeast: 2000 }
);
const vectors = everyValidator((v) => v.bounds !== undefined && /^Vector[23]\(/.test(v.accepts ?? ''));

const vectorOf = (accepts: string, component: number): string =>
  accepts.startsWith('Vector2')
    ? `Vector2(${component}, ${component})`
    : `Vector3(${component}, ${component}, ${component})`;

describe('a float bound compares at the width its setter takes', () => {
  it('has slots of each width to ask about', () => {
    expect(scalars.length).toBeGreaterThan(500);
    expect(
      scalars.filter(({ nodeType, key }) => propertyFloatWidth(nodeType, key) === 'float64').length
    ).toBeGreaterThan(30);
    expect(vectors.length).toBeGreaterThan(5);
  });

  it('takes the spelling of each inclusive end, which float32 can round past the end', () => {
    const refused = scalars.flatMap(({ label, key, validator }) =>
      endsOf(validator)
        .filter((end) => !end.exclusive && !isSetterEndExclusive(validator, end))
        .filter((end) => crossesItsOwnEnd(validator, key, end))
        .map((end) => `${label} ${end.side} ${end.at}`)
    );
    expect(refused).toEqual([]);
  });

  it('reads a number that float32 rounds onto an end as that end, unless the setter takes a double', () => {
    const wrong = scalars.flatMap(({ label, nodeType, key, validator }) =>
      endsOf(validator).flatMap((end) => {
        const value = unresolvedByFloat32(end);
        const isReadAsEnd = severityOf(validator, key, value) === severityOf(validator, key, end.at);
        const isFloat32 = propertyFloatWidth(nodeType, key) === 'float32';
        return isReadAsEnd === isFloat32 ? [] : [`${label} ${end.side} ${end.at}, at ${value}`];
      })
    );
    expect(wrong).toEqual([]);
  });

  it('narrows each vector component to float32 before the bound', () => {
    const wrong = vectors.flatMap(({ label, key, validator }) =>
      endsOf(validator)
        .filter((end) => validator(key, vectorOf(validator.accepts!, unresolvedByFloat32(end)), 1) !== null)
        .map((end) => `${label} ${end.side} ${end.at}`)
    );
    expect(wrong).toEqual([]);
  });
});
