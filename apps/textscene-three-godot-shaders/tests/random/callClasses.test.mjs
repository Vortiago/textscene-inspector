import { describe, expect, it } from 'vitest';
import { callClassesOf } from './callClasses.mjs';

const literal = (text) => ({ kind: 'literal', text });
const parameter = { kind: 'parameter', index: 0 };
const call = (name, ...args) => ({ kind: 'call', name, args });

describe('callClassesOf', () => {
  it('gives no class for a call that Vulkan bounds by the float lane tolerance', () => {
    expect(callClassesOf(call('sqrt', parameter))).toEqual([]);
  });

  it.each([
    ['exp', 'exp'],
    ['exp2', 'exp'],
    ['pow', 'pow'],
    ['sinh', 'hyperbolic'],
    ['cosh', 'hyperbolic'],
    ['tanh', 'tanh'],
    ['atan', 'arc'],
    ['asin', 'arc'],
    ['acos', 'arc'],
  ])('gives %s the class %s', (name, callClass) => {
    expect(callClassesOf(call(name, parameter))).toEqual([callClass]);
  });

  it.each(['asinh', 'acosh', 'atanh', 'inverse', 'determinant', 'mod', 'refract'])(
    'leaves %s unbounded',
    (name) => {
      expect(callClassesOf(call(name, parameter))).toEqual(['unbounded']);
    }
  );

  it('gives no class for sin of literals inside [-pi, pi]', () => {
    expect(callClassesOf(call('sin', call('vec4', literal('1.5'), literal('-2.0'))))).toEqual([]);
  });

  it.each([
    ['an input', parameter],
    ['a literal past pi', call('vec4', literal('19.79f'))],
    ['a call with an input in it', call('cos', call('vec2', parameter))],
  ])('leaves sin of %s unbounded', (_description, argument) => {
    expect(callClassesOf(call('sin', argument))).toEqual(['unbounded']);
  });

  it('counts a call inside the argument of another class, each class once', () => {
    expect(callClassesOf(call('exp', call('exp2', call('sin', parameter))))).toEqual(['exp', 'unbounded']);
  });
});
