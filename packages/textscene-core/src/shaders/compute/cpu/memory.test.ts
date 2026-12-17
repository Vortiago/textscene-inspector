import { describe, expect, it } from 'vitest';
import type { StructNode } from '../../language/shaderTree.js';
import { BoundMemory, byteSize, laneStrideOf, structType, type MemoryType } from './memory.js';
import type { StructOf } from './values.js';

const NO_STRUCTS: StructOf = () => undefined;

/** The type of the one member `type` of a std430 block. */
function memberTypeOf(type: string, order: 'column_major' | 'row_major' = 'column_major'): MemoryType {
  return structType([{ name: 'member', type }], 'std430', NO_STRUCTS, order).members[0]!.type;
}

const lanesOf = (type: MemoryType) => {
  if (type.kind !== 'lanes') throw new Error(`expected lanes, got ${type.kind}`);
  return type;
};

describe('laneStrideOf', () => {
  it('is one 32-bit lane for a vector in memory', () => {
    expect(laneStrideOf(lanesOf(memberTypeOf('vec3')))).toBe(4);
  });

  it('is the stride a type gives, as for a column of a row-major matrix', () => {
    const spread: MemoryType & { kind: 'lanes' } = {
      kind: 'lanes',
      scalar: 'float',
      lanes: 2,
      laneStride: 8,
    };
    expect(laneStrideOf(spread)).toBe(8);
  });
});

describe('structType', () => {
  it('places the members at their std430 offsets and rounds the size to the largest alignment', () => {
    const type = structType(
      [
        { name: 'a', type: 'float' },
        { name: 'b', type: 'vec3' },
      ],
      'std430',
      NO_STRUCTS
    );
    expect(type.members.map((member) => [member.name, member.offset])).toEqual([
      ['a', 0],
      ['b', 16],
    ]);
    expect(type.size).toBe(32);
  });

  it('rounds a std140 struct up to a vec4', () => {
    expect(structType([{ name: 'a', type: 'float' }], 'std140', NO_STRUCTS).size).toBe(16);
  });

  it('gives an empty struct no members and no size', () => {
    expect(structType([], 'std430', NO_STRUCTS)).toMatchObject({ kind: 'struct', members: [], size: 0 });
  });

  it('keeps the offset a member forces', () => {
    const type = structType([{ name: 'a', type: 'uint', offset: 16 }], 'std430', NO_STRUCTS);
    expect(type.members[0]!.offset).toBe(16);
  });

  it('types an array member with its stride and length', () => {
    expect(memberTypeOf('float[3]')).toMatchObject({ kind: 'array', stride: 4, length: 3 });
  });

  it('leaves the length of a runtime-sized last member to the buffer', () => {
    const type = structType([{ name: 'values', type: 'uint', isRuntimeSized: true }], 'std430', NO_STRUCTS);
    expect(type.members[0]!.type).toMatchObject({ kind: 'array', stride: 4, length: undefined });
  });

  it('lays out a matrix by columns, or by rows when it is row-major', () => {
    expect(memberTypeOf('mat2x3')).toMatchObject({ kind: 'matrix', columnStride: 16, rowStride: 4 });
    expect(memberTypeOf('mat2x3', 'row_major')).toMatchObject({
      kind: 'matrix',
      columnStride: 4,
      rowStride: 8,
    });
  });

  it('types a nested struct member by its own members', () => {
    const inner: StructNode = {
      kind: 'struct',
      name: 'Inner',
      members: [{ name: 'x', type: 'vec2' }],
      position: { file: 'memory.glsl', line: 1, column: 1 },
    };
    const type = structType([{ name: 'inner', type: 'Inner' }], 'std430', (name) =>
      name === 'Inner' ? inner : undefined
    );
    expect(type.members[0]!.type).toMatchObject({ kind: 'struct', size: 8 });
  });

  it('refuses a type that has no 32-bit memory layout', () => {
    expect(() => structType([{ name: 'a', type: 'f16vec2' }], 'std430', NO_STRUCTS)).toThrow(
      'expected a 32-bit value type or a struct in memory, got f16vec2'
    );
  });
});

describe('byteSize', () => {
  it('takes four bytes a lane, the last lane without padding', () => {
    expect(byteSize(memberTypeOf('vec3'))).toBe(12);
  });

  it('spans the stride between the lanes of a spread vector', () => {
    expect(byteSize({ kind: 'lanes', scalar: 'float', lanes: 3, laneStride: 16 })).toBe(36);
  });

  it('takes the columns of a column-major matrix, each at its stride', () => {
    expect(byteSize(memberTypeOf('mat2x3'))).toBe(32);
  });

  it('takes the rows of a row-major matrix, each at its stride', () => {
    expect(byteSize(memberTypeOf('mat2x3', 'row_major'))).toBe(24);
  });

  it('takes the size a struct holds', () => {
    expect(byteSize(structType([{ name: 'a', type: 'vec3' }], 'std430', NO_STRUCTS))).toBe(16);
  });

  it('takes the stride of each element of an array', () => {
    expect(byteSize(memberTypeOf('vec3[2]'))).toBe(32);
  });

  it('takes no bytes for a runtime-sized array, which its buffer sizes', () => {
    expect(byteSize({ kind: 'array', element: memberTypeOf('uint'), stride: 4 })).toBe(0);
  });
});

describe('BoundMemory', () => {
  const runtimeArray: MemoryType & { kind: 'array' } = {
    kind: 'array',
    element: memberTypeOf('uint'),
    stride: 16,
  };

  it('reports the length of its bytes', () => {
    expect(new BoundMemory(new ArrayBuffer(12)).byteLength).toBe(12);
  });

  describe('fits', () => {
    const memory = new BoundMemory(new ArrayBuffer(8));

    it('holds a range that ends at the last byte', () => {
      expect(memory.fits(4, 4)).toBe(true);
      expect(memory.fits(0, 0)).toBe(true);
    });

    it('refuses a range one byte past the end or before the start', () => {
      expect(memory.fits(5, 4)).toBe(false);
      expect(memory.fits(-1, 4)).toBe(false);
    });
  });

  describe('lengthOf', () => {
    it('is the length a fixed array holds', () => {
      const fixed = { ...runtimeArray, length: 7 };
      expect(new BoundMemory(new ArrayBuffer(8)).lengthOf(0, fixed)).toBe(7);
    });

    it('is the whole elements of a runtime-sized array that fit after the offset', () => {
      expect(new BoundMemory(new ArrayBuffer(40)).lengthOf(8, runtimeArray)).toBe(2);
    });

    it('is zero when the offset is past the end', () => {
      expect(new BoundMemory(new ArrayBuffer(8)).lengthOf(16, runtimeArray)).toBe(0);
    });
  });

  describe('markLane', () => {
    it('marks nothing before writes are recorded', () => {
      const memory = new BoundMemory(new ArrayBuffer(8));
      memory.markLane(0);
      expect(memory.written).toBeUndefined();
    });

    it('marks the four bytes of a lane once writes are recorded', () => {
      const memory = new BoundMemory(new ArrayBuffer(8));
      memory.recordWrites();
      memory.markLane(4);
      expect([...memory.written!]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    });
  });
});
