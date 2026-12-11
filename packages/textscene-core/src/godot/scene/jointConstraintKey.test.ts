import { describe, expect, it } from 'vitest';
import { jointConstraintKey } from './jointConstraintKey';

describe('jointConstraintKey', () => {
  it('reads the axis prefix and leaf of a 6DOF constraint', () => {
    expect(jointConstraintKey('joint_constraints/y/angular_limit_lower')).toEqual({
      axis: 'y/',
      leaf: 'angular_limit_lower',
    });
  });
  it('leaves an unknown axis in the invalid flat key', () => {
    expect(jointConstraintKey('joint_constraints/w/linear_limit_upper')).toEqual({
      axis: '',
      leaf: 'w/linear_limit_upper',
    });
  });
  it('drops a suffix only on an axis constraint', () => {
    expect(jointConstraintKey('joint_constraints/z/linear_limit_upper/extra')).toEqual({
      axis: 'z/',
      leaf: 'linear_limit_upper',
    });
    expect(jointConstraintKey('joint_constraints/linear_limit_upper/extra')).toEqual({
      axis: '',
      leaf: 'linear_limit_upper/extra',
    });
  });
});
