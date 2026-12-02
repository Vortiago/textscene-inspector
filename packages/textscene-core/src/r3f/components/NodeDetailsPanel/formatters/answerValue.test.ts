import { describe, expect, it } from 'vitest';
import { variant } from '../../../renderer.js';
import { VARIANT_TYPE as T } from '../../../../godot/variant/variantType.js';
import { valueOfAnswer } from './answerValue.js';

describe('valueOfAnswer', () => {
  it('reads a Variant answer back from its text', () => {
    expect(valueOfAnswer(variant('Vector2(1, 2)'))).toMatchObject({ type: T.VECTOR2 });
  });

  it('reads a primitive answer as its Godot value', () => {
    expect(valueOfAnswer(2)).toEqual({ type: T.INT, value: 2 });
  });

  it('reads text that does not parse as Nil', () => {
    expect(valueOfAnswer({ type: 'Vector2', text: 'Vector2(' }).type).toBe(T.NIL);
  });
});
