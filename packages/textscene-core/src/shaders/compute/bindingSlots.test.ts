import { describe, expect, it } from 'vitest';
import { bindingBytesOf, bindingsBySlot, heldBytesOf, keyOf, numberedResources } from './bindingSlots.js';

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

describe('keyOf', () => {
  it('names a slot by its set and binding', () => {
    expect(keyOf({ set: 2, binding: 7 })).toBe('2:7');
  });

  it('tells set 1 binding 12 from set 11 binding 2', () => {
    expect(keyOf({ set: 1, binding: 12 })).not.toBe(keyOf({ set: 11, binding: 2 }));
  });
});

describe('numberedResources', () => {
  it('numbers each draft in order and keeps its fields', () => {
    const { resources } = numberedResources([
      { set: 0, binding: 0, name: 'a' },
      { set: 0, binding: 1, name: 'b' },
    ]);
    expect(resources).toEqual([
      { set: 0, binding: 0, name: 'a', index: 0, slot: 0 },
      { set: 0, binding: 1, name: 'b', index: 1, slot: 1 },
    ]);
  });

  it('gives drafts at one set and binding one slot', () => {
    const { resources, slots } = numberedResources([
      { set: 0, binding: 3 },
      { set: 1, binding: 0 },
      { set: 0, binding: 3 },
    ]);
    expect(resources.map(({ slot }) => slot)).toEqual([0, 1, 0]);
    expect(slots).toEqual([
      { set: 0, binding: 3 },
      { set: 1, binding: 0 },
    ]);
  });

  it('gives no resource and no slot for no draft', () => {
    expect(numberedResources([])).toEqual({ resources: [], slots: [] });
  });
});

describe('bindingBytesOf', () => {
  const image = (byteLength: number) => ({
    width: 1,
    height: 1,
    format: 'DATA_FORMAT_R8_UNORM',
    bytes: new ArrayBuffer(byteLength),
  });

  it('counts the bytes of buffers, images and arrays of images', () => {
    const bindings = [
      { set: 0, binding: 0, buffer: new ArrayBuffer(10) },
      { set: 0, binding: 1, image: image(20) },
      { set: 0, binding: 2, images: [image(30), image(40)] },
    ];
    expect(bindingBytesOf(bindings)).toBe(100);
  });

  it('counts a buffer bound at two bindings once for each binding', () => {
    const shared = new ArrayBuffer(8);
    expect(
      bindingBytesOf([
        { set: 0, binding: 0, buffer: shared },
        { set: 0, binding: 1, buffer: shared },
      ])
    ).toBe(16);
  });

  it('counts no bytes for no binding or a sampler', () => {
    expect(bindingBytesOf([])).toBe(0);
    expect(
      bindingBytesOf([
        { set: 0, binding: 0, sampler: { filter: 'nearest' as const, repeat: 'clamp' as const } },
      ])
    ).toBe(0);
  });
});

describe('heldBytesOf', () => {
  const emptyImage = { width: 1, height: 1, format: 'DATA_FORMAT_R8_UNORM', bytes: new ArrayBuffer(0) };

  it('charges an empty binding more than nothing', () => {
    expect(heldBytesOf([{ set: 0, binding: 0, buffer: new ArrayBuffer(0) }])).toBeGreaterThan(0);
  });

  it('charges each image of an array as its own object', () => {
    const one = heldBytesOf([{ set: 0, binding: 0, images: [emptyImage] }]);
    expect(heldBytesOf([{ set: 0, binding: 0, images: [emptyImage, emptyImage] }])).toBeGreaterThan(one);
  });

  it('adds the bytes the buffers hold', () => {
    const empty = heldBytesOf([{ set: 0, binding: 0, buffer: new ArrayBuffer(0) }]);
    expect(heldBytesOf([{ set: 0, binding: 0, buffer: new ArrayBuffer(64) }])).toBe(empty + 64);
  });
});
