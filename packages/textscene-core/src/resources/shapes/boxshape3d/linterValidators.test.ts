import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import { checkerFor, expectAccepted, expectError } from '../../../linter/testing/validatorCheck';
import './linterValidators';

describe('BoxShape3D size', () => {
  const check = checkerFor('BoxShape3D');

  it.each(['Vector3(-1, 1, 1)', 'Vector3(1, -0.01, 1)', 'Vector3(1, 1, -inf)', 'Vector3i(1, 1, -1)'])(
    'errors on %s, whose negative component set_size refuses',
    (size) => {
      expectError(check('size', size), 'components must be >= 0');
    }
  );

  it.each(['Vector3(0, 0, 0)', 'Vector3(2, 1, 3)', 'Vector3(inf, nan, 0)'])('takes %s', (size) => {
    expectAccepted(check('size', size));
  });

  it('cites the guard', () => {
    expect(validatorRegistry.declarationFor('BoxShape3D', 'size')!.grounding).toEqual({
      kind: 'enforced',
      cite: 'box_shape_3d.cpp:100',
    });
  });
});
