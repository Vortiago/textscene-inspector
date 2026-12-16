import { describe, expect, it } from 'vitest';
import type { GlobalQualifiers } from '../template/templateTree.js';
import type { Expression } from '../language/shaderTree.js';
import { ComputeRefusal } from './computeRefusal.js';
import { layoutNumber } from './layoutQualifiers.js';

const POSITION = { file: 'layout.glsl', line: 3, column: 1 };

const constant = (value: number): Expression => ({
  kind: 'constant',
  type: 'int',
  values: [value],
  position: POSITION,
});

const qualifiersOf = (layout: GlobalQualifiers['layout']): GlobalQualifiers => ({ layout, words: [] });

describe('layoutNumber', () => {
  it('reads the value of a named layout entry', () => {
    const qualifiers = qualifiersOf([{ name: 'binding', value: constant(5) }]);
    expect(layoutNumber(qualifiers, 'binding', POSITION)).toBe(5);
  });

  it('takes the last of a repeated name', () => {
    const qualifiers = qualifiersOf([
      { name: 'binding', value: constant(1) },
      { name: 'binding', value: constant(2) },
    ]);
    expect(layoutNumber(qualifiers, 'binding', POSITION)).toBe(2);
  });

  it('gives nothing for a name the layout lacks', () => {
    expect(layoutNumber(qualifiersOf([]), 'set', POSITION)).toBeUndefined();
  });

  it('gives nothing for an entry with no value', () => {
    expect(layoutNumber(qualifiersOf([{ name: 'std430' }]), 'std430', POSITION)).toBeUndefined();
  });

  it('reads zero as a value', () => {
    const qualifiers = qualifiersOf([{ name: 'set', value: constant(0) }]);
    expect(layoutNumber(qualifiers, 'set', POSITION)).toBe(0);
  });

  it('refuses a value that is not a constant, as unsupported', () => {
    const variable: Expression = {
      kind: 'variable',
      name: 'SIZE',
      type: 'int',
      position: POSITION,
    } as Expression;
    const qualifiers = qualifiersOf([{ name: 'binding', value: variable }]);
    expect(() => layoutNumber(qualifiers, 'binding', POSITION)).toThrow(ComputeRefusal);
    expect(() => layoutNumber(qualifiers, 'binding', POSITION)).toThrow(
      'expected a constant for layout binding, found an expression'
    );
  });
});
