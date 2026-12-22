import { parseForESLint } from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import {
  LIST_SCANS,
  PER_ELEMENT_CALLBACKS,
  enclosingRepeat,
  hasFixedLength,
  isFunction,
  methodNameOf,
  readsOuterList,
  readsMovedPosition,
  variableOf,
} from './repeats.mjs';

function linkParents(node, visitorKeys) {
  for (const key of visitorKeys[node.type] ?? []) {
    for (const child of [node[key]].flat()) {
      if (!child) continue;
      child.parent = node;
      linkParents(child, visitorKeys);
    }
  }
}

function findAll(node, visitorKeys, predicate) {
  const children = (visitorKeys[node.type] ?? []).flatMap((key) => [node[key]].flat()).filter(Boolean);
  const below = children.flatMap((child) => findAll(child, visitorKeys, predicate));
  return predicate(node) ? [node, ...below] : below;
}

const sizeOf = ({ range }) => range[1] - range[0];

const contains = (outer, node) => outer.range[0] <= node.range[0] && outer.range[1] >= node.range[1];

// `<=` lets the module scope win over the global scope, which has the same block.
const scopeAt = (scopeManager, node) =>
  scopeManager.scopes
    .filter((scope) => contains(scope.block, node))
    .reduce((inner, scope) => (sizeOf(scope.block) <= sizeOf(inner.block) ? scope : inner));

function parse(code) {
  const { ast, scopeManager, visitorKeys } = parseForESLint(code, {
    range: true,
    loc: true,
    sourceType: 'module',
    ecmaVersion: 'latest',
  });
  linkParents(ast, visitorKeys);
  const find = (predicate) => {
    const [found] = findAll(ast, visitorKeys, predicate);
    if (!found) throw new Error(`expected a node that matches ${predicate} in: ${code}`);
    return found;
  };
  return { find, scopeAt: (node) => scopeAt(scopeManager, node) };
}

const callOf = (method) => (node) => methodNameOf(node) === method;

function repeatAround(code) {
  const { find, scopeAt } = parse(code);
  const probe = find(callOf('probe'));
  return enclosingRepeat(probe, scopeAt(probe))?.type;
}

function fixedLengthOfProbed(code) {
  const { find, scopeAt } = parse(code);
  const [target] = find(callOf('probe')).arguments;
  return hasFixedLength(target, scopeAt(target));
}

// The code marks the expression under test as `probe(...)`, inside the repeat that reads it.
function readInRepeat(read, code) {
  const { find, scopeAt } = parse(code);
  const probe = find(callOf('probe'));
  const [target] = probe.arguments;
  const scope = scopeAt(target);
  return read(target, enclosingRepeat(probe, scope), scope);
}

describe('LIST_SCANS', () => {
  it('holds the calls that walk a list', () => {
    expect(['includes', 'findIndex', 'filter'].filter((name) => LIST_SCANS.has(name))).toHaveLength(3);
  });

  it('leaves out a call that maps a list and a keyed lookup', () => {
    expect(['map', 'get', 'has'].filter((name) => LIST_SCANS.has(name))).toEqual([]);
  });
});

describe('PER_ELEMENT_CALLBACKS', () => {
  it('holds every list scan', () => {
    expect([...LIST_SCANS].filter((name) => !PER_ELEMENT_CALLBACKS.has(name))).toEqual([]);
  });

  it('holds the calls that run a callback per element without a scan', () => {
    expect(['map', 'forEach', 'reduce', 'sort'].every((name) => PER_ELEMENT_CALLBACKS.has(name))).toBe(true);
  });
});

describe('isFunction', () => {
  const typeIsFunction = (code, type) => isFunction(parse(code).find((node) => node.type === type));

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

describe('methodNameOf', () => {
  const nameOfCall = (code) => methodNameOf(parse(code).find((node) => node.type === 'CallExpression'));

  it('names the method a call reads from an object', () => {
    expect(nameOfCall('list.includes(x);')).toBe('includes');
  });

  it('names nothing for a call of a plain function', () => {
    expect(nameOfCall('includes(x);')).toBeUndefined();
  });

  it('names nothing for a computed method', () => {
    expect(nameOfCall('list[includes](x);')).toBeUndefined();
  });
});

describe('variableOf', () => {
  function lookUp(code) {
    const { find, scopeAt } = parse(code);
    const [identifier] = find(callOf('probe')).arguments;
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

describe('hasFixedLength', () => {
  it('accepts a constant array literal', () => {
    expect(fixedLengthOfProbed("const axes = ['x', 'y']; log.probe(axes);")).toBe(true);
  });

  it('rejects a parameter', () => {
    expect(fixedLengthOfProbed('function f(list) { log.probe(list); }')).toBe(false);
  });

  it('rejects an empty Array an index write grows', () => {
    expect(fixedLengthOfProbed('const seen = new Array(); let n = 0; seen[n++] = 1; log.probe(seen);')).toBe(
      false
    );
  });

  it('rejects an array whose length a write sets', () => {
    expect(fixedLengthOfProbed('const seen = []; seen.length = 9; log.probe(seen);')).toBe(false);
  });

  it('rejects a list grown by push', () => {
    expect(fixedLengthOfProbed('const seen = []; seen.push(1); log.probe(seen);')).toBe(false);
  });

  it('rejects a list grown by an index write', () => {
    expect(fixedLengthOfProbed('const seen = []; let n = 0; seen[n++] = 1; log.probe(seen);')).toBe(false);
  });

  it('accepts a typed array sized by a constant, which an index write cannot grow', () => {
    const code = 'const SIZE = 4; const words = new Uint32Array(SIZE); words[0] = 1; log.probe(words);';
    expect(fixedLengthOfProbed(code)).toBe(true);
  });

  it('rejects a literal that spreads another list', () => {
    expect(fixedLengthOfProbed('function f(list) { log.probe([0, ...list]); }')).toBe(false);
  });
});

describe('enclosingRepeat', () => {
  it('finds the loop over a user list', () => {
    expect(repeatAround('function f(list) { for (const x of list) log.probe(x); }')).toBe('ForOfStatement');
  });

  it('finds the per-element call over a user list', () => {
    expect(repeatAround('function f(list) { list.map((x) => log.probe(x)); }')).toBe('CallExpression');
  });

  it('finds no repeat in a function that nothing runs per element', () => {
    const code = 'function f(list) { for (const x of list) register(() => log.probe(x)); }';
    expect(repeatAround(code)).toBeUndefined();
  });

  it('finds no repeat in the list a for-of reads once', () => {
    expect(repeatAround('function f() { for (const x of log.probe()) use(x); }')).toBeUndefined();
  });

  it('finds no repeat in a counted loop from a fixed number to a constant by a fixed step', () => {
    const code = 'const MAX = 8; for (let i = 0; i < MAX; i += 2) log.probe(i);';
    expect(repeatAround(code)).toBeUndefined();
  });

  it('finds a counted loop whose start the user sets', () => {
    const code = 'function f(start) { for (let i = start; i < 8; i++) log.probe(i); }';
    expect(repeatAround(code)).toBe('ForStatement');
  });

  it('finds a counted loop whose step the user sets', () => {
    const code = 'function f(step) { for (let i = 0; i < 8; i += step) log.probe(i); }';
    expect(repeatAround(code)).toBe('ForStatement');
  });
});

describe('readsMovedPosition', () => {
  const resumes = (code) => readInRepeat(readsMovedPosition, code);

  it('accepts a start the loop sets from a scan', () => {
    const code =
      "function f(text) { for (let at = text.indexOf('a'); at >= 0; at = text.indexOf('a', at + 1)) log.probe(at + 1); }";
    expect(resumes(code)).toBe(true);
  });

  it('rejects a loop counter, which a fixed step moves', () => {
    const code = 'function f(list) { for (let i = 0; i < list.length; i++) log.probe(i + 1); }';
    expect(resumes(code)).toBe(false);
  });

  it('accepts a start the pass moves past a computed end', () => {
    const code =
      "function f(text) { let start = 0; while (start < 9) { const end = text.indexOf('a', start); log.probe(start); start = end + 1; } }";
    expect(resumes(code)).toBe(true);
  });
});

describe('readsOuterList', () => {
  const readsOuter = (code) => readInRepeat(readsOuterList, code);

  it('accepts a list from outside the repeat', () => {
    expect(readsOuter('function f(list, words) { for (const x of list) log.probe(words); }')).toBe(true);
  });

  it('rejects the list of the element itself', () => {
    expect(readsOuter('function f(list) { for (const x of list) log.probe(x.words); }')).toBe(false);
  });

  it('rejects an entry keyed by a for counter', () => {
    const code = 'function f(rows) { for (let i = 0; i < rows.length; i++) log.probe(rows[i]); }';
    expect(readsOuter(code)).toBe(false);
  });

  it('rejects an entry keyed by a callback index', () => {
    const code = 'function f(names, scopes) { names.map((name, i) => log.probe(scopes[i])); }';
    expect(readsOuter(code)).toBe(false);
  });

  it('rejects an entry keyed by the first name of an entries pair', () => {
    const code = 'function f(lists, by) { for (const [key] of lists.entries()) log.probe(by.get(key)); }';
    expect(readsOuter(code)).toBe(false);
  });

  it('accepts an entry keyed by the second name of an entries pair', () => {
    const code = 'function f(lists, by) { for (const [, v] of lists.entries()) log.probe(by.get(v)); }';
    expect(readsOuter(code)).toBe(true);
  });

  it('accepts an entry keyed by an element value, which passes can share', () => {
    const code = 'function f(names, scopes) { names.map((name) => log.probe(scopes.get(name))); }';
    expect(readsOuter(code)).toBe(true);
  });

  it('accepts an entry keyed by a property of the element', () => {
    const code = 'function f(items, groups) { items.map((item) => log.probe(groups.get(item.kind))); }';
    expect(readsOuter(code)).toBe(true);
  });
});
