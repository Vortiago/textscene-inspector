import { describe, expect, it } from 'vitest';
import { bindReads, type ConstantScope } from './constantReads.js';
import { GlslangFolding } from './glslangFolding.js';
import { godotConstantDouble } from './godotNumber.js';
import { NameScope } from './nameScope.js';
import { returnedValue } from './parsedTree.testkit.js';

const SUM = 'float f(float a, float b) { return a + b; }';

const scopeOf = (lanesByName: Record<string, readonly (number | boolean)[] | undefined>): ConstantScope => {
  const scope: ConstantScope = new NameScope();
  for (const [name, lanes] of Object.entries(lanesByName)) scope.declare(name, lanes);
  return scope;
};

describe('bindReads', () => {
  it('folds a read of a constant to the lanes its scope holds', () => {
    const folding = new GlslangFolding(godotConstantDouble);
    const sum = returnedValue(SUM);
    bindReads(sum, scopeOf({ a: [2], b: [3] }), folding);
    expect(folding.lanesOf(sum)).toEqual([5]);
  });

  it('leaves a read the scope does not fold unbound', () => {
    const folding = new GlslangFolding(godotConstantDouble);
    const sum = returnedValue(SUM);
    bindReads(sum, scopeOf({ a: [2], b: undefined }), folding);
    expect(folding.lanesOf(sum)).toBeUndefined();
  });

  it('binds a read in an enclosing scope', () => {
    const folding = new GlslangFolding(godotConstantDouble);
    const sum = returnedValue(SUM);
    const outer = scopeOf({ a: [2], b: [3] });
    bindReads(sum, outer.child(), folding);
    expect(folding.lanesOf(sum)).toEqual([5]);
  });

  it('binds nothing in an expression with no variable', () => {
    const folding = new GlslangFolding(godotConstantDouble);
    const constant = returnedValue('float f() { return 4.0; }');
    bindReads(constant, scopeOf({ a: [2] }), folding);
    expect(folding.lanesOf(constant)).toEqual([4]);
  });
});
