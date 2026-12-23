import { describe, expect, it } from 'vitest';
import type { TscnNode } from '../parser/types';
import type { LiveNode } from './liveNode';
import { deepestSeated, isDirectChild, mayNameGlbObject, nodesAlong, seatOf } from './childSeat';

const child = (name: string, instanceSubPath?: string): LiveNode => ({
  name,
  type: 'Node3D',
  properties: {},
  rawProperties: {},
  children: [],
  ...(instanceSubPath ? { instanceSubPath } : {}),
});

describe('seatOf', () => {
  it('is the name of a direct child', () => {
    expect(seatOf(child('Lamp'))).toEqual(['Lamp']);
  });

  it('is the path below the instance and the name for a deeper child', () => {
    expect(seatOf(child('Lamp', 'Arm/Hand'))).toEqual(['Arm', 'Hand', 'Lamp']);
  });

  it('drops the empty names of a doubled or a closing slash (edge case)', () => {
    expect(seatOf(child('Lamp', 'Arm//Hand/'))).toEqual(['Arm', 'Hand', 'Lamp']);
  });
});

describe('isDirectChild', () => {
  it.each([
    ['a node below the instance node', child('Lamp'), true],
    ['a node below another node', child('Lamp', 'Arm'), false],
    ['an override', { ...child('Lamp'), overridesExistingNode: true }, false],
  ])('answers for %s', (_, node, expected) => {
    expect(isDirectChild(node)).toBe(expected);
  });
});

describe('deepestSeated', () => {
  const children = [child('Arm'), child('Hand', 'Arm'), child('Arm', 'Other')];

  it('finds the child that the most names reach', () => {
    expect(deepestSeated(children, ['Arm', 'Hand', 'Lamp'])).toEqual({ index: 1, length: 2 });
  });

  it('skips a child that is no candidate', () => {
    const isNotHand = ({ name }: TscnNode) => name !== 'Hand';
    expect(deepestSeated(children, ['Arm', 'Hand'], isNotHand)).toEqual({ index: 0, length: 1 });
  });

  it('is null where only the name of a deeper child matches (edge case)', () => {
    expect(deepestSeated(children, ['Hand'])).toBeNull();
  });

  it('is null for an empty path (edge case)', () => {
    expect(deepestSeated(children, [])).toBeNull();
  });
});

describe('nodesAlong', () => {
  const deep = { ...child('Hand', 'Arm'), children: [child('Ring')] };
  const namesAlong = (tree: LiveNode[], path: string[]) =>
    nodesAlong(tree, path).map(({ node, index, length }) => [node.name, index, length]);

  it('enters a deeper child at its seat, then its own children by name', () => {
    expect(namesAlong([child('Leg'), deep], ['Arm', 'Hand', 'Ring'])).toEqual([
      ['Hand', 1, 2],
      ['Ring', 0, 3],
    ]);
  });

  it('stops where no child has the next name', () => {
    expect(namesAlong([deep], ['Arm', 'Hand', 'Nail'])).toEqual([['Hand', 0, 2]]);
  });

  it('passes over an override left at a deeper seat, which found no node (edge case)', () => {
    const override: LiveNode = { ...child('Hand', 'Arm'), overridesExistingNode: true };
    expect(nodesAlong([override], ['Arm', 'Hand'])).toEqual([]);
  });

  it('is empty for an empty path (edge case)', () => {
    expect(nodesAlong([deep], [])).toEqual([]);
  });
});

describe('mayNameGlbObject', () => {
  const tree = [child('Own'), child('Deep', 'Part'), { ...child('Arm'), overridesExistingNode: true }];

  it.each([
    ['a name that no heading states', ['Part', 'Tip'], true],
    ['a node below an override, which only an object of the GLB can take', ['Arm', 'Hand'], true],
    ['a node below one that a heading adds', ['Own', 'Missing'], false],
    ['a node below one that a heading adds to an object', ['Part', 'Deep', 'Missing'], false],
  ])('answers for %s', (_, path, expected) => {
    expect(mayNameGlbObject(tree, path)).toBe(expected);
  });
});
