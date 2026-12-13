import { describe, expect, it } from 'vitest';
import { parsedShader } from './parseShader.js';
import { block, declaration, flow, not, variable } from './lowering/nodes.js';
import type { Expression } from './shaderTree.js';
import {
  builtInsNamed,
  everyExpression,
  everyExpressionIn,
  everyStatement,
  someIn,
  variablesRead,
  withExpressionsMapped,
} from './treeWalk.js';

const tree = (source: string) => parsedShader(`shader_type spatial;\n${source}`).tree;

const at = { file: 'user.gdshader', line: 1, column: 1 };
const leaf = (name: string) => variable(name, 'bool', at);

describe('walking a shader tree', () => {
  it('keeps sibling, block and operand order, with each parent first', () => {
    const first = leaf('first');
    const condition = leaf('condition');
    const value = leaf('value');
    const negated = not(value);
    const yes = declaration('local', 'bool', negated, at);
    const no = leaf('no');
    const branch = flow('FLOW_OP_IF', [condition], [block([yes], at), block([no], at)], at);
    const nested = block([first, branch], at);
    const last = leaf('last');
    const body = block([nested, last], at);
    expect([...everyStatement(body)]).toEqual([nested, first, branch, yes, no, last]);
    expect([...everyExpressionIn(body)]).toEqual([first, condition, negated, value, no, last]);
  });

  it('walks deeply nested blocks without using the call stack', () => {
    let body = block([leaf('end')], at);
    for (let i = 0; i < 12000; i++) body = block([body], at);
    expect([...everyStatement(body)]).toHaveLength(12001);
  });

  it('walks long expression chains without using the call stack', () => {
    let root: Expression = leaf('end');
    for (let i = 0; i < 12000; i++) root = not(root);
    expect([...everyExpression(root)]).toHaveLength(12001);
  });

  it('stops reading as soon as a match is found', () => {
    function* items() {
      yield leaf('one');
      yield leaf('two');
      throw new Error('walked past the match');
    }
    expect(someIn(items(), (item) => item.name === 'two')).toBe(true);
  });

  it('copies only the path to a replacement and leaves the input untouched', () => {
    const first = leaf('first');
    const middle = leaf('middle');
    const last = leaf('last');
    const after = leaf('after');
    const body = block([first, not(middle), last], at);
    const changed = withExpressionsMapped(body, (part) => (part === middle ? after : part));
    expect(changed.statements[0]).toBe(first);
    expect(changed.statements[2]).toBe(last);
    expect([...everyExpressionIn(changed)]).toEqual([first, not(after), after, last]);
    expect([...everyExpressionIn(body)]).toEqual([first, not(middle), middle, last]);
  });

  it('keeps the original tree when no expression changes', () => {
    const body = block([declaration('local', 'bool', not(leaf('value')), at)], at);
    expect(withExpressionsMapped(body, (part) => part)).toBe(body);
  });
});

describe('variablesRead', () => {
  it('names each built-in every function reads, once', () => {
    const shader = tree(
      'void vertex() {\n\tVERTEX.x += TIME;\n}\nvoid fragment() {\n\tALBEDO = vec3(TIME);\n}\n'
    );
    expect(variablesRead(shader, (variable) => variable.builtIn !== undefined)).toEqual(
      new Set(['VERTEX', 'TIME', 'ALBEDO'])
    );
  });

  it('keeps only the variables `keeps` keeps', () => {
    const shader = tree('uniform float level;\nvoid fragment() {\n\tALBEDO = vec3(level);\n}\n');
    expect(variablesRead(shader, (variable) => variable.isUniform === true)).toEqual(new Set(['level']));
  });

  it('names nothing for a shader with no function', () => {
    expect(variablesRead(tree(''), () => true)).toEqual(new Set());
  });
});

describe('builtInsNamed', () => {
  it('names each built-in a function reads or writes, and no uniform', () => {
    const shader = tree('uniform float level;\nvoid fragment() {\n\tALBEDO = vec3(level * TIME);\n}\n');
    expect(builtInsNamed(shader)).toEqual(new Set(['ALBEDO', 'TIME']));
  });

  it('names nothing for a shader with no function', () => {
    expect(builtInsNamed(tree(''))).toEqual(new Set());
  });
});
