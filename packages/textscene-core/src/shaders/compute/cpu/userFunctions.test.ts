import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { floatResultsOf } from './floatResults.testkit.js';

describe('a user function return', () => {
  it('converts an int to the uint the function returns', () => {
    const body = `uint wrapped() { return -1; }
void main() { result.values[0] = float(wrapped() == 0xffffffffu); }`;
    expect(floatResultsOf(body)[0]).toBe(1);
  });

  it('rounds an int to the float the function returns', () => {
    const body = `float rounded() { return 16777217; }
void main() { result.values[0] = float(rounded() == 16777216.0); }`;
    expect(floatResultsOf(body)[0]).toBe(1);
  });
});

describe('a call of an overloaded user function', () => {
  it('takes the overload whose arguments match best, whatever the order of declaration', () => {
    const body = `float pick(float a, float b) { return 1.0; }
float pick(int a, float b) { return 2.0; }
void main() { result.values[0] = pick(1, 2); }`;
    expect(floatResultsOf(body)[0]).toBe(2);
  });

  it('refuses a call no overload matches best, as glslang does', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
float pick(float a, int b) { return 1.0; }
float pick(int a, float b) { return 2.0; }
void main() { pick(1, 1); }
`;
    const { refusal } = compileComputeStage({ path: 'ambiguous.glsl', text });
    expect(refusal?.message).toContain('ambiguous best function under implicit type conversion');
  });
});
