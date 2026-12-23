import { describe, expect, it } from 'vitest';

import type { ControlProperties } from '../../../nodes/2d/ui/control/types';
import { nativeTheme } from './nativeTheme';
import { defineShare } from './solveHandoff';
import { askedWhileHidden, isVisibleInTree, painterView, withChildren } from './solveTree';
import type { SolveNode } from './solveTree';
import { controlNode, solveNode } from './testing/solveNode';

function nodeWith(properties: Record<string, unknown>): SolveNode {
  return { ...solveNode(), path: 'C', node: controlNode('C', 'Control', properties) };
}

/** Both consumed fields plus a representative of everything else. */
function fullProps(): Record<string, unknown> {
  return {
    modulate: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
    selfModulate: { r: 0.25, g: 1, b: 1, a: 1 },
    visible: false,
    text: 'hello',
    customMinimumSize: { x: 4, y: 8 },
  };
}

describe('painterView', () => {
  it('carries no `modulate` or `selfModulate` key at all', () => {
    const view = painterView<ControlProperties>(nodeWith(fullProps()));
    expect(Object.keys(view)).not.toContain('modulate');
    expect(Object.keys(view)).not.toContain('selfModulate');
    // An `undefined`-valued key is still a key a helper can destructure.
    expect('modulate' in view).toBe(false);
    expect('selfModulate' in view).toBe(false);
  });

  it('is not the property bag itself', () => {
    const n = nodeWith(fullProps());
    expect(painterView<ControlProperties>(n)).not.toBe(n.node.properties);
  });

  it('leaves the property bag untouched — the walker and solvers read it there', () => {
    const n = nodeWith(fullProps());
    painterView<ControlProperties>(n);
    expect(n.node.properties).toEqual(fullProps());
  });

  it('returns the same object on every call for one node — painters memoize on props identity', () => {
    const n = nodeWith(fullProps());
    expect(painterView<ControlProperties>(n)).toBe(painterView<ControlProperties>(n));
  });

  it('returns the same object for two `SolveNode`s over one property bag', () => {
    const properties = fullProps();
    const a: SolveNode = { ...solveNode(), path: 'A', node: controlNode('C', 'Control', properties) };
    const b: SolveNode = { ...solveNode(), path: 'B', node: controlNode('C', 'Control', properties) };
    expect(painterView<ControlProperties>(a)).toBe(painterView<ControlProperties>(b));
  });

  it('gives two nodes with their own bags their own views', () => {
    const a = nodeWith({ ...fullProps(), text: 'a' });
    const b = nodeWith({ ...fullProps(), text: 'b' });
    expect(painterView<ControlProperties>(a)).not.toBe(painterView<ControlProperties>(b));
  });

  it('keeps every other property at its exact value', () => {
    const properties = fullProps();
    const view = painterView<ControlProperties>(nodeWith(properties)) as Record<string, unknown>;
    expect(view).toEqual({
      visible: false,
      text: 'hello',
      customMinimumSize: { x: 4, y: 8 },
    });
    // Shallow: a nested value is the same object, never a clone.
    expect(view['customMinimumSize']).toBe(properties['customMinimumSize']);
  });

  it('narrows an empty bag to an empty view rather than failing', () => {
    expect(painterView<ControlProperties>(nodeWith({}))).toEqual({});
  });
});

// `canvas_item.cpp:62`
describe('isVisibleInTree', () => {
  it('holds for a visible node below visible ones', () => {
    expect(isVisibleInTree(nodeWith({}))).toBe(true);
    expect(isVisibleInTree(nodeWith({ visible: true }))).toBe(true);
  });

  it('is false for a node that is hidden itself', () => {
    expect(isVisibleInTree(nodeWith({ visible: false }))).toBe(false);
  });

  it('is false below a hidden node', () => {
    expect(isVisibleInTree({ ...nodeWith({ visible: true }), parentVisibleInTree: false })).toBe(false);
  });
});

describe('withChildren', () => {
  const child = nodeWith({ text: 'child' });

  it('gives a copy the children, and leaves the node its own', () => {
    const n = nodeWith({ text: 'a' });
    expect(withChildren(n, [child]).children).toEqual([child]);
    expect(n.children).toEqual([]);
  });

  it('keeps each other field of the node', () => {
    const n = { ...nodeWith({ text: 'a' }), children: [child] };
    expect(withChildren(n, [])).toEqual({ ...n, children: [] });
  });

  it('keeps the shares of the node', () => {
    let calls = 0;
    const share = defineShare(() => ++calls);
    const n = nodeWith({ text: 'a' });
    const theme = nativeTheme(1);
    expect(share(withChildren(n, [child]), theme)).toBe(share(n, theme));
    expect(calls).toBe(1);
  });
});

describe('askedWhileHidden', () => {
  it('marks the node and each node below it', () => {
    const n = { ...nodeWith({ visible: false }), children: [nodeWith({ text: 'child' })] };
    const asked = askedWhileHidden(n);
    expect([asked, ...asked.children]).toMatchObject([
      { isAskedWhileHidden: true },
      { isAskedWhileHidden: true },
    ]);
    expect(n).not.toHaveProperty('isAskedWhileHidden');
  });

  it('gives one object for one node', () => {
    const n = nodeWith({ visible: false });
    expect(askedWhileHidden(n)).toBe(askedWhileHidden(n));
  });

  it('keeps the shares of the node', () => {
    const share = defineShare(() => ({}));
    const n = nodeWith({ visible: false });
    const theme = nativeTheme(1);
    expect(share(askedWhileHidden(n), theme)).toBe(share(n, theme));
  });
});
