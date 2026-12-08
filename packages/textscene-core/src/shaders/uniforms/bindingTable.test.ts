import { describe, expect, it } from 'vitest';
import { writeBindings, type Binding } from './bindingTable';

interface Scene {
  readonly size: number;
  readonly corners: readonly number[];
}

const TABLE: readonly Binding<Scene>[] = [
  { uniform: 'size', godot: 'test', value: ({ size }) => size },
  { uniform: 'corners', godot: 'test', value: ({ corners }) => corners },
];

/** A value node that counts each write, as a block member's writer. */
function countedNode(value: unknown) {
  const node = { writes: 0, held: value };
  return Object.defineProperty(node, 'value', {
    get: () => node.held,
    set: (next: unknown) => {
      node.writes += 1;
      node.held = next;
    },
  }) as typeof node & { value: unknown };
}

describe('writeBindings', () => {
  it("writes each value the table gives into its uniform's node", () => {
    const size = countedNode(0);
    writeBindings(TABLE, new Map([['size', size]]), { size: 0.25, corners: [] });
    expect(size.value).toBe(0.25);
  });

  it('leaves a node unwritten while it holds the value already', () => {
    const size = countedNode(0.25);
    writeBindings(TABLE, new Map([['size', size]]), { size: 0.25, corners: [] });
    expect(size.writes).toBe(0);
  });

  it('writes a negative zero over a zero', () => {
    const size = countedNode(0);
    writeBindings(TABLE, new Map([['size', size]]), { size: -0, corners: [] });
    expect(Object.is(size.value, -0)).toBe(true);
  });

  it("copies an array value into the node's own array", () => {
    const corners = { array: [0, 0, 0, 9] };
    const held = corners.array;
    writeBindings(TABLE, new Map([['corners', corners]]), { size: 0, corners: [1, 2, 3] });
    expect(corners.array).toBe(held);
    expect(held).toEqual([1, 2, 3, 9]);
  });

  it('skips a uniform the stage does not read', () => {
    expect(() => writeBindings(TABLE, new Map(), { size: 1, corners: [] })).not.toThrow();
  });

  it('fails on a value that is not an array for an array node (error case)', () => {
    expect(() => writeBindings(TABLE, new Map([['size', { array: [] }]]), { size: 1, corners: [] })).toThrow(
      'expected an array value for the block array size, got number'
    );
  });
});
