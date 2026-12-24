import { describe, expect, it } from 'vitest';
import { isFunction, unwrapped, variableOf } from './eslintAst.mjs';
import { parsedCode } from './eslintAstHarness.mjs';

describe('isFunction', () => {
  const typeIsFunction = (code, type) => isFunction(parsedCode(code).find((node) => node.type === type));

  it('accepts an arrow function', () => {
    expect(typeIsFunction('const f = () => 1;', 'ArrowFunctionExpression')).toBe(true);
  });

  it('rejects a call of a function', () => {
    expect(typeIsFunction('f();', 'CallExpression')).toBe(false);
  });

  it('accepts a function declaration and a function expression', () => {
    expect(typeIsFunction('function f() {}', 'FunctionDeclaration')).toBe(true);
    expect(typeIsFunction('const f = function () {};', 'FunctionExpression')).toBe(true);
  });
});

describe('unwrapped', () => {
  it('finds the member inside nested assertions and an optional chain', () => {
    const { find } = parsedCode('draw(<Scene>(view?.scene! as Scene satisfies Scene));');
    const argument = find((node) => node.type === 'CallExpression').arguments[0];
    expect(unwrapped(argument)).toBe(find((node) => node.type === 'MemberExpression'));
  });

  it('preserves an expression without a wrapper', () => {
    const identifier = parsedCode('scene;').find((node) => node.type === 'Identifier');
    expect(unwrapped(identifier)).toBe(identifier);
  });

  it('leaves a missing expression absent', () => {
    expect(unwrapped(undefined)).toBeUndefined();
  });
});

describe('variableOf', () => {
  function lookUp(code) {
    const { find, scopeAt } = parsedCode(code);
    const [identifier] = find((node) => node.callee?.property?.name === 'probe').arguments;
    return variableOf(identifier, scopeAt(identifier));
  }

  it('finds a variable an outer scope declares', () => {
    const variable = lookUp('const list = []; function f() { log.probe(list); }');
    expect(variable.defs[0].parent.kind).toBe('const');
  });

  it('finds nothing for a name no scope declares', () => {
    expect(lookUp('log.probe(missing);')).toBeUndefined();
  });

  it('finds the innermost of two variables with one name', () => {
    const variable = lookUp('const list = []; function f(list) { log.probe(list); }');
    expect(variable.defs[0].type).toBe('Parameter');
  });
});
