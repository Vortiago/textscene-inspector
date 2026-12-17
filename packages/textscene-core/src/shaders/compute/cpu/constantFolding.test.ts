import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

describe('an expression of const variables', () => {
  it('folds a const local as glslang folds its literal', () => {
    const values = floatResultsOf(`
void main() {
  const float a = 16777216.0;
  const float b = 1.0;
  result.values[0] = (a + b) - a;
  result.values[1] = (a + b) > a ? 1.0 : 0.0;
}`);
    expect(values.slice(0, 2)).toEqual([1, 1]);
  });

  it('folds a const global as glslang folds its literal', () => {
    const values = floatResultsOf(`
const float a = 16777216.0;
const float b = 1.0;
void main() {
  result.values[0] = (a + b) - a;
}`);
    expect(values[0]).toBe(1);
  });
});

describe('a swizzle assigned its own vector', () => {
  it('writes the lanes the vector held before the assignment', () => {
    const values = floatResultsOf(`
void main() {
  vec2 v = vec2(1.0, 2.0);
  v.yx = v;
  result.values[0] = v.x;
  result.values[1] = v.y;
}`);
    expect(values.slice(0, 2)).toEqual([2, 1]);
  });
});

describe('an assignment read as a value', () => {
  it('gives the value assigned, not the target the write changed', () => {
    const values = floatResultsOf(`
void main() {
  vec2 v = vec2(float(gl_GlobalInvocationID.x) + 1.0, 2.0);
  vec2 copy = (v.yx = v);
  result.values[0] = copy.x;
  result.values[1] = copy.y;
}`);
    expect(values.slice(0, 2)).toEqual([1, 2]);
  });
});
