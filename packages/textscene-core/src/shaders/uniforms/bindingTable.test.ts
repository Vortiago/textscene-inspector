import { describe, expect, it } from 'vitest';
import { BindingTargets, writeBindings, type Binding } from './bindingTable';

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
  it('reads fresh values without resolving the same names again on a later draw', () => {
    let names = 0;
    const table: readonly Binding<number>[] = [
      {
        get uniform() {
          names++;
          return 'time';
        },
        godot: 'render_scene_data_rd.cpp:149',
        value: (time) => time,
      },
    ];
    const time = { value: 0 };
    const targets = new BindingTargets([['time', time]]);
    writeBindings(table, targets, 1);
    const afterFirst = names;
    expect(time.value).toBe(1);
    writeBindings(table, targets, 2);
    expect(time.value).toBe(2);
    expect(names).toBe(afterFirst);
  });

  it('keeps a missing target in the right row when two tables use opposite orders', () => {
    const corners = { array: [0, 0] };
    const targets = new BindingTargets([['corners', corners]]);
    const rows = targets.forTable(TABLE);
    expect(rows).toEqual([undefined, corners]);

    writeBindings([...TABLE].reverse(), targets, { size: 1, corners: [2, 3] });
    expect(corners.array).toEqual([2, 3]);
    expect(targets.forTable(TABLE)).toBe(rows);
  });

  it('binds the latest declarations when a later stage adds, replaces or drops a member', () => {
    const targets = new BindingTargets<{ value: number } | { array: number[] }>();
    const first = { value: 0 };
    const second = { value: 0 };
    const corners = { array: [0, 0] };
    targets.set('size', first);
    writeBindings(TABLE, targets, { size: 1, corners: [] });
    targets.set('corners', corners);
    writeBindings(TABLE, targets, { size: 2, corners: [3, 4] });
    expect(corners.array).toEqual([3, 4]);
    targets.set('size', second);
    writeBindings(TABLE, targets, { size: 3, corners: [5, 6] });
    expect(first.value).toBe(2);
    expect(second.value).toBe(3);
    targets.delete('corners');
    writeBindings(TABLE, targets, { size: 4, corners: [7, 8] });
    expect(corners.array).toEqual([5, 6]);
    targets.clear();
    writeBindings(TABLE, targets, { size: 5, corners: [] });
    expect(second.value).toBe(4);
  });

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
