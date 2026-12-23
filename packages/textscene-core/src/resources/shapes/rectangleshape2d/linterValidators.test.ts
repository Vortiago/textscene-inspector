import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import { checkerFor, expectAccepted, expectError } from '../../../linter/testing/validatorCheck';
import './linterValidators';

describe('RectangleShape2D size', () => {
  const check = checkerFor('RectangleShape2D');

  it.each(['Vector2(-1, 20)', 'Vector2(20, -0.01)', 'Vector2(-inf, 20)', 'Vector2i(20, -1)'])(
    'errors on %s, whose negative component set_size refuses',
    (size) => {
      expectError(check('size', size), 'components must be >= 0');
    }
  );

  it.each(['Vector2(0, 0)', 'Vector2(20, 10)', 'Vector2(inf, nan)'])('takes %s', (size) => {
    expectAccepted(check('size', size));
  });

  it('cites the guard', () => {
    expect(validatorRegistry.declarationFor('RectangleShape2D', 'size')!.grounding).toEqual({
      kind: 'enforced',
      cite: 'rectangle_shape_2d.cpp:61',
    });
  });
});
