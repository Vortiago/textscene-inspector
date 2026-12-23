import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readVariant } from '../../godot/variant/strToVar.js';
import { expectAccepted, expectError } from '../testing/validatorCheck.js';
import { v } from './v.js';

vi.mock('../../godot/variant/strToVar.js', { spy: true });

const outlines = v.arrayLiteral('outlines', {
  typedAs: 'PackedVector2Array',
  enforced: 'navigation_polygon.cpp:121',
});
const check = (value: string) => outlines('outlines', value, 1);

describe('the elements of an array that a setter types', () => {
  beforeEach(() => {
    vi.mocked(readVariant).mockClear();
  });

  it.each([
    '[]',
    '[PackedVector2Array(0, 0, 1, 1),\n PackedVector2Array()]',
    'Array[PackedVector2Array]([PackedVector2Array(0, 0), ])',
  ])('parses no value where each element names the type: %s', (value) => {
    expectAccepted(check(value));
    expect(readVariant).not.toHaveBeenCalled();
  });

  it('parses an array with an element of another type, and reports it', () => {
    expectError(check('[PackedVector2Array(0, 0), 5]'), 'got int at index 1');
    expect(readVariant).toHaveBeenCalledOnce();
  });

  it('parses an array with a comment, which can hide the comma before an element', () => {
    expectError(check('[PackedVector2Array(0, 0) ; "\n, 5]'), 'got int at index 1');
  });
});
