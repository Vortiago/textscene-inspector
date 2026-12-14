import { describe, expect, it } from 'vitest';
import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import { componentSnapshots, valueOfSceneValue, variant, variantOf } from './variant.js';

describe('component snapshots', () => {
  it('keeps each set of numbers through a later move and writes canonical text on demand', () => {
    const capture = componentSnapshots(T.VECTOR2);
    const numbers = [Math.PI, 1e-8];
    const first = capture(numbers);
    numbers[0] = -42.5;
    const second = capture(numbers);
    expect(second.text).toEqual(variantOf({ type: T.VECTOR2, value: numbers }).text);
    const original = { type: T.VECTOR2, value: [Math.PI, 1e-8] } as const;
    expect(first.components).toEqual(original.value);
    expect(valueOfSceneValue(first)).toEqual(original);
    expect(first.text).toBe(variantOf(original).text);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.components)).toBe(true);
  });

  it('exposes the usual enumerable properties when a host reads or serialises a transform', () => {
    const type = T.TRANSFORM3D;
    const value = [1, 0, 0, 0, 1, 0, 0, 0, 1, -123.456, 1e10, 0];
    const pose = componentSnapshots(type)(value);
    const direct = variantOf({ type, value });
    expect({ ...pose }).toEqual(direct);
    expect(JSON.stringify(pose)).toBe(JSON.stringify(direct));
    expect(new Proxy(pose, {}).text).toBe(direct.text);
  });
});

describe('valueOfSceneValue', () => {
  it('reads a whole number as an int', () => {
    expect(valueOfSceneValue(1)).toEqual({ type: T.INT, value: 1 });
  });

  it('reads a variant as the value it parsed', () => {
    expect(valueOfSceneValue(variant('Vector2(1, 2)')).type).toBe(T.VECTOR2);
  });

  it.each([undefined, null, 1n, Symbol('x'), () => 1, { type: 'Nil', text: 'null' }])(
    'throws for %s, which is no value a host can pass',
    (value) => {
      expect(() => valueOfSceneValue(value as never)).toThrow('expected a boolean, a number, a string');
    }
  );
});

describe('the components of a Variant', () => {
  it('gives the numbers of a vector in the order its constructor takes them', () => {
    expect(variant('Vector2(110, 45.5)').components).toEqual([110, 45.5]);
  });

  it('gives the channels of a colour', () => {
    expect(variant('Color(1, 0.5, 0, 1)').components).toEqual([1, 0.5, 0, 1]);
  });

  it('gives none for a type that is not a run of numbers', () => {
    expect(variant('NodePath("A")').components).toBeUndefined();
  });
});
