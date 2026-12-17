import { describe, expect, it } from 'vitest';
import { parsedShader } from './parseShader.js';
import { block, declaration, flow, not, variable } from './lowering/nodes.js';
import type { Expression } from './shaderTree.js';
import {
  builtInsNamed,
  everyExpression,
  everyExpressionIn,
  everyStatement,
  fixedArraySizeOf,
  hasArraySize,
  mappedParts,
  mapScoped,
  RUNTIME_SIZED,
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

  it('exhausts the walk when no item matches', () => {
    const visited: number[] = [];
    expect(
      someIn([1, 2], (item) => {
        visited.push(item);
        return item === 0;
      })
    ).toBe(false);
    expect(visited).toEqual([1, 2]);
  });

  it('never calls the predicate on an empty walk', () => {
    expect(
      someIn([], () => {
        throw new Error('unexpected visit');
      })
    ).toBe(false);
  });

  it('propagates a failed search', () => {
    expect(() =>
      someIn([1], () => {
        throw new Error('bad node');
      })
    ).toThrow('bad node');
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

describe('mappedParts', () => {
  it('reuses the array if all items survive', () => {
    const original = [leaf('left'), leaf('right')];
    expect(mappedParts(original, (item) => item)).toBe(original);
  });

  it('copies the prefix and visits each item only once', () => {
    const before = [1, 2, 3, 4];
    const visited: number[] = [];
    const after = mappedParts(before, (item) => {
      visited.push(item);
      return item % 2 === 0 ? -item : item;
    });
    expect(visited).toEqual([1, 2, 3, 4]);
    expect(after).toEqual([1, -2, 3, -4]);
    expect(before).toEqual([1, 2, 3, 4]);
  });

  it('leaves the source intact if a later replacement fails', () => {
    const original = [1, 2];
    expect(() =>
      mappedParts(original, (item) => {
        if (item === 2) throw new Error('bad part');
        return 3;
      })
    ).toThrow('bad part');
    expect(original).toEqual([1, 2]);
  });

  it('reuses an empty list', () => {
    const none: number[] = [];
    expect(mappedParts(none, (item) => item + 1)).toBe(none);
  });
});

describe('mapScoped', () => {
  it('hides a name after its initialiser until the end of its block', () => {
    const value = leaf('x');
    const body = block([block([declaration('x', 'bool', value, at), value], at), value], at);
    const reads: boolean[] = [];
    const result = mapScoped(body, [], (part, hidden) => {
      reads.push(hidden.has('x'));
      return part;
    });
    expect(reads).toEqual([false, true, false]);
    expect(result).toBe(body);
  });

  it('starts with the parameter names and keeps the caller’s names unchanged', () => {
    const names = new Set(['arg']);
    const value = leaf('arg');
    const body = block([declaration('x', 'bool', value, at)], at);
    const changed = mapScoped(body, names, (part, hidden) => (hidden.has('arg') ? leaf('new') : part));
    expect([...everyExpressionIn(changed)]).toEqual([leaf('new')]);
    expect(names).toEqual(new Set(['arg']));
  });

  it('leaves the source and names intact on error', () => {
    const names = new Set(['arg']);
    const body = block([declaration('x', 'bool', undefined, at), leaf('x')], at);
    expect(() =>
      mapScoped(body, names, () => {
        throw new Error('failed rewrite');
      })
    ).toThrow('failed rewrite');
    expect(names).toEqual(new Set(['arg']));
    expect([...everyExpressionIn(body)]).toEqual([leaf('x')]);
  });

  it('returns an empty block without invoking the mapper', () => {
    const body = block([], at);
    expect(
      mapScoped(body, [], () => {
        throw new Error('unexpected visit');
      })
    ).toBe(body);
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

describe('array sizes', () => {
  const sized = (arraySize: number) => variable('values', 'float', at, arraySize);
  const arrayConstruct: Expression = {
    kind: 'array construct',
    type: 'float',
    arraySize: 2,
    elements: [leaf('first'), leaf('second')],
    position: at,
  };

  it('reads a sized array variable as an array of its size', () => {
    expect(hasArraySize(sized(3))).toBe(true);
    expect(fixedArraySizeOf(sized(3))).toBe(3);
  });

  it('reads an array construct as an array of its size', () => {
    expect(hasArraySize(arrayConstruct)).toBe(true);
    expect(fixedArraySizeOf(arrayConstruct)).toBe(2);
  });

  it('reads one value as no array', () => {
    expect(hasArraySize(leaf('one'))).toBe(false);
    expect(fixedArraySizeOf(leaf('one'))).toBeUndefined();
  });

  it('reads an array of no size as an array with no fixed size', () => {
    expect(hasArraySize(sized(RUNTIME_SIZED))).toBe(true);
    expect(fixedArraySizeOf(sized(RUNTIME_SIZED))).toBeUndefined();
  });

  it('reads an array of one element as fixed', () => {
    expect(fixedArraySizeOf(sized(1))).toBe(1);
  });
});
