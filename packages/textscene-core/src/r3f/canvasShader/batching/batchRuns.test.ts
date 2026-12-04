import { describe, expect, it } from 'vitest';
import { mergeRuns } from './batchRuns';

/** An item that joins a neighbour of the same `state`, and a run that names its items. */
const joins = (a: string, b: string) => a[0] === b[0];
const merged = (items: readonly string[], start: number, end: number) => items.slice(start, end).join('');

describe('mergeRuns', () => {
  it('draws each run of joining items as one item, in their order', () => {
    const items = ['a1', 'a2', 'a3', 'b1', 'b2'];

    mergeRuns(items, joins, merged);

    expect(items).toEqual(['a1a2a3', 'b1b2']);
  });

  it('keeps an item that joins neither neighbour as it is', () => {
    const items = ['a1', 'b1', 'a2'];

    mergeRuns(items, joins, merged);

    expect(items).toEqual(['a1', 'b1', 'a2']);
  });

  it('keeps the items of a run that the merge leaves', () => {
    const items = ['a1', 'a2', 'b1', 'b2'];

    mergeRuns(items, joins, (items, start, end) =>
      items[start] === 'a1' ? null : merged(items, start, end)
    );

    expect(items).toEqual(['a1', 'a2', 'b1b2']);
  });

  it('asks each item only whether it joins the item before it, as Godot breaks a batch', () => {
    const asked: string[] = [];
    const items = ['a1', 'a2', 'b1'];

    mergeRuns(items, (a, b) => (asked.push(`${a}>${b}`), joins(a, b)), merged);

    expect(asked).toEqual(['a1>a2', 'a2>b1']);
  });
});
