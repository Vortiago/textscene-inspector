import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import { checkerFor, expectAccepted, expectError } from '../../../linter/testing/validatorCheck';
import './linterValidators';

describe('StyleBoxTexture axis stretch', () => {
  const check = checkerFor('StyleBoxTexture');

  it.each([
    ['axis_stretch_horizontal', 'style_box_texture.cpp:130'],
    ['axis_stretch_vertical', 'style_box_texture.cpp:140'],
  ])('errors on %s outside 0 to 2, which %s refuses', (key, guard) => {
    expectError(check(key, '-1'), '0-2 (got -1)');
    expectError(check(key, '3'), '0-2 (got 3)');
    for (const accepted of ['0', '1', '2']) expectAccepted(check(key, accepted));
    expect(validatorRegistry.declarationFor('StyleBoxTexture', key)!.grounding).toEqual({
      kind: 'enforced',
      cite: guard,
    });
  });
});
