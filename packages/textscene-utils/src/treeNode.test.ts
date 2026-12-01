import { describe, expect, it } from 'vitest';
import { isNodeHandle } from './treeNode.js';

describe('isNodeHandle', () => {
  it('knows a node by its children', () => {
    expect(isNodeHandle({ path: '/root/Main', type: 'Node', getChildren: () => [] })).toBe(true);
  });

  it('refuses a Variant, which has no children', () => {
    expect(isNodeHandle({ type: 'Vector2', text: 'Vector2(1, 2)' })).toBe(false);
  });

  it('refuses null and a primitive', () => {
    expect([null, 1, 'Main'].map(isNodeHandle)).toEqual([false, false, false]);
  });
});
