import { describe, expect, it } from 'vitest';
import { orderOldestFirst } from './lifetimeOrder';

function orderOf(ages: readonly number[]): number[] {
  const order: number[] = [];
  orderOldestFirst(
    order,
    ages.map((time) => ({ time }))
  );
  return order;
}

describe('orderOldestFirst', () => {
  it('puts the older particle first', () => {
    expect(orderOf([0.1, 0.9, 0.5])).toEqual([1, 2, 0]);
  });

  // Godot 4.6.3 left these orders after `Array.sort_custom`, which runs `SortArray`, on equal items.
  it('leaves 16 equal ages in index order and turns 17 round', () => {
    expect(orderOf(Array(16).fill(1))).toEqual(Array.from({ length: 16 }, (_, index) => index));
    expect(orderOf(Array(17).fill(1))).toEqual(Array.from({ length: 17 }, (_, index) => 16 - index));
  });

  it('orders no particle for an empty emitter', () => {
    expect(orderOf([])).toEqual([]);
  });
});
