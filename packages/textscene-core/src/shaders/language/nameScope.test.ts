import { describe, expect, it } from 'vitest';
import { NameScope } from './nameScope.js';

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
