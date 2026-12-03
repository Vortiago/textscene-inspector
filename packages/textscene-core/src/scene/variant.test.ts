import { describe, expect, it } from 'vitest';
import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import { valueOfSceneValue, variant } from './variant.js';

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
