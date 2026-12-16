import { describe, expect, it } from 'vitest';
import { bindingsBySlot } from './bindingSlots.js';

const SLOTS = [
  { set: 0, binding: 1 },
  { set: 1, binding: 0 },
];

describe('bindingsBySlot', () => {
  it("gives each slot the first binding at it, as Godot's uniform set takes", () => {
    const first = { set: 0, binding: 1, buffer: new ArrayBuffer(4) };
    const second = { set: 0, binding: 1, buffer: new ArrayBuffer(8) };
    expect(bindingsBySlot(SLOTS, { bindings: [first, second] })[0]).toBe(first);
  });

  it('leaves out a binding at no slot, and leaves a slot nothing binds empty', () => {
    const undeclared = { set: 3, binding: 1 };
    expect(bindingsBySlot(SLOTS, { bindings: [undeclared] })).toEqual([undefined, undefined]);
  });
});
