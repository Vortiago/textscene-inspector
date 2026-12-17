import { describe, expect, it } from 'vitest';
import { block, declaration, flow } from './lowering/nodes.js';
import { innerScopes, NameScope } from './nameScope.js';
import type { BlockNode, Flow, Statement } from './shaderTree.js';

describe('NameScope', () => {
  it('finds a name its enclosing scope declares', () => {
    const outer = new NameScope<number>();
    outer.declare('a', 1);
    expect(outer.child().find('a')).toBe(1);
  });

  it('hides an outer declaration with an inner declaration of nothing', () => {
    const outer = new NameScope<number | undefined>();
    outer.declare('a', 1);
    const inner = outer.child();
    inner.declare('a', undefined);
    expect(inner.find('a')).toBeUndefined();
  });

  it("tells a block's own declaration from an outer one", () => {
    const outer = new NameScope<number>();
    outer.declare('a', 1);
    expect(outer.child().declaresHere('a')).toBe(false);
  });
});

const at = { file: 'user.gdshader', line: 1, column: 1 };
const twoBlocks = (op: Flow) => flow(op, [], [block([], at), block([], at)], at);

const scopesOf = (statement: Statement, scope: NameScope<number>) =>
  innerScopes(statement, scope).map(([, inner]) => inner);

describe('innerScopes', () => {
  it('gives a nested block a scope of its own', () => {
    const scope = new NameScope<number>();
    const nested = block([], at);
    const [[inner, innerScope]] = innerScopes(nested, scope) as [[BlockNode, NameScope<number>]];
    expect(inner).toBe(nested);
    innerScope.declare('a', 1);
    expect(scope.find('a')).toBeUndefined();
  });

  it('gives a statement with no block no scope', () => {
    expect(innerScopes(declaration('a', 'float', undefined, at), new NameScope<number>())).toEqual([]);
  });

  it('gives each block of an if a scope of its own', () => {
    const [then, otherwise] = scopesOf(twoBlocks('FLOW_OP_IF'), new NameScope<number>());
    expect(then).not.toBe(otherwise);
  });

  it.each(['FLOW_OP_FOR', 'FLOW_OP_SWITCH'] as const)(
    'shares one new scope across the blocks of a %s',
    (op) => {
      const scope = new NameScope<number>();
      const [first, second] = scopesOf(twoBlocks(op), scope);
      expect(first).toBe(second);
      expect(first).not.toBe(scope);
    }
  );

  it.each(['FLOW_OP_CASE', 'FLOW_OP_DEFAULT'] as const)(
    'gives the blocks of a %s the scope it stands in',
    (op) => {
      const scope = new NameScope<number>();
      const scopes = scopesOf(twoBlocks(op), scope);
      expect(scopes).toHaveLength(2);
      for (const inner of scopes) expect(inner).toBe(scope);
    }
  );

  it('gives nothing for a flow with no block', () => {
    expect(innerScopes(flow('FLOW_OP_BREAK', [], [], at), new NameScope<number>())).toEqual([]);
  });
});
