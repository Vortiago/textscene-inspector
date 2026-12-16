import { perObject } from '@textscene/utils/perObject';
import {
  blockLayout,
  columnStride,
  elementStride,
  type BlockPacking,
  type MatrixOrder,
  type OrderedMember,
} from '../../template/blockLayout.js';
import { elementOf, glslShapeOf, isSixteenBit, type GlslScalar } from '../../template/glslTypes.js';
import type { Value } from './lanes.js';
import type { StructOf } from './values.js';

/** How a value lies in a buffer: its lanes, members or elements at their byte offsets. */
export type MemoryType =
  | {
      readonly kind: 'lanes';
      readonly scalar: GlslScalar;
      readonly lanes: number;
      /** The bytes between two lanes: a column of a row-major matrix is spread over its rows. */
      readonly laneStride?: number;
    }
  | {
      readonly kind: 'matrix';
      readonly columns: number;
      readonly rows: number;
      /** The bytes between the same lane of two columns. */
      readonly columnStride: number;
      /** The bytes between the same lane of two rows. */
      readonly rowStride: number;
    }
  | { readonly kind: 'struct'; readonly members: readonly PlacedType[]; readonly size: number }
  | {
      readonly kind: 'array';
      readonly element: MemoryType;
      readonly stride: number;
      /** Nothing for the runtime-sized last member of a buffer: the buffer's length decides. */
      readonly length?: number;
    };

export interface PlacedType {
  readonly name: string;
  readonly offset: number;
  readonly type: MemoryType;
}

/** The bytes of one 32-bit lane. */
export const LANE_BYTES = 4;

/** The bytes between two lanes of a vector in memory. */
export const laneStrideOf = (type: MemoryType & { kind: 'lanes' }) => type.laneStride ?? LANE_BYTES;

/** Each struct's memory type made once per program, packing and order, so nested levels share one. */
const structTypesOf = perObject((_structOf: StructOf) => new Map<string, MemoryType>());

/** The memory type of `type`, an element of it when `arraySize` is given, as `packing` lays it out. */
function memoryType(
  type: string,
  arraySize: number | undefined,
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder
): MemoryType {
  if (arraySize !== undefined) {
    return {
      kind: 'array',
      element: memoryType(type, undefined, packing, structOf, order),
      stride: elementStride(type, packing, structOf, order),
      length: arraySize,
    };
  }
  const element = elementOf(type);
  if (element.arraySize !== undefined)
    return memoryType(element.type, element.arraySize, packing, structOf, order);
  const struct = structOf(type);
  if (struct) {
    const types = structTypesOf(structOf);
    const key = `${type} ${packing} ${order}`;
    const known = types.get(key);
    if (known) return known;
    const made = structType(struct.members, packing, structOf, order);
    types.set(key, made);
    return made;
  }
  const shape = glslShapeOf(type);
  if (!shape || isSixteenBit(shape.scalar))
    throw new Error(`expected a 32-bit value type or a struct in memory, got ${type}`);
  if (shape.columns === 1) return { kind: 'lanes', scalar: shape.scalar, lanes: shape.rows };
  const isRowMajor = order === 'row_major';
  const vectorStride = columnStride(isRowMajor ? shape.columns : shape.rows, packing);
  return {
    kind: 'matrix',
    columns: shape.columns,
    rows: shape.rows,
    columnStride: isRowMajor ? LANE_BYTES : vectorStride,
    rowStride: isRowMajor ? vectorStride : LANE_BYTES,
  };
}

/** A block's members; a runtime-sized last member is laid out as one element and given no length. */
export function structType(
  members: readonly (OrderedMember & { arraySize?: number | null; isRuntimeSized?: boolean })[],
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder = 'column_major'
): MemoryType & { kind: 'struct' } {
  const sized = members.map((member) => ({
    name: member.name,
    type: member.type,
    ...(member.matrixOrder ? { matrixOrder: member.matrixOrder } : {}),
    ...(member.offset === undefined ? {} : { offset: member.offset }),
    ...(member.align === undefined ? {} : { align: member.align }),
    ...(member.isRuntimeSized
      ? { arraySize: 1 }
      : member.arraySize == null
        ? {}
        : { arraySize: member.arraySize }),
  }));
  const layout = blockLayout(sized, packing, structOf, order);
  const placed = layout.members.map((member, index): PlacedType => {
    const type = memoryType(member.type, member.arraySize, packing, structOf, member.matrixOrder ?? order);
    const runtime =
      members[index]!.isRuntimeSized && type.kind === 'array' ? { ...type, length: undefined } : type;
    return { name: member.name, offset: member.offset, type: runtime };
  });
  return { kind: 'struct', members: placed, size: layout.size };
}

/**
 * The bytes a value of `type` takes, a runtime-sized array none beyond its fixed part.
 * @canonical The bytes a GLSL block member type takes
 */
export function byteSize(type: MemoryType): number {
  switch (type.kind) {
    case 'lanes':
      return (type.lanes - 1) * laneStrideOf(type) + LANE_BYTES;
    case 'matrix':
      return type.rowStride > type.columnStride
        ? type.rows * type.rowStride
        : type.columns * type.columnStride;
    case 'struct':
      return type.size;
    default:
      return type.stride * (type.length ?? 0);
  }
}

/** A buffer the dispatch reads and writes, little-endian as every Vulkan device Godot runs on. */
export class BoundMemory {
  readonly view: DataView;
  /** Set by `recordWrites`: a byte is 1 once a store reaches it. */
  written: Uint8Array | undefined;

  constructor(readonly bytes: ArrayBuffer) {
    this.view = new DataView(bytes);
  }

  get byteLength(): number {
    return this.bytes.byteLength;
  }

  recordWrites(): void {
    this.written = new Uint8Array(this.bytes.byteLength);
  }

  /** A value out of range reads zero and writes nothing, as robust buffer access does. */
  fits(offset: number, size: number): boolean {
    return offset >= 0 && offset + size <= this.bytes.byteLength;
  }

  /** A runtime-sized array holds the whole elements that fit after `offset`. */
  lengthOf(offset: number, type: MemoryType & { kind: 'array' }): number {
    return type.length ?? Math.max(0, Math.floor((this.bytes.byteLength - offset) / type.stride));
  }

  /** Marks the lane at `offset` as written. */
  markLane(offset: number): void {
    const { written } = this;
    if (!written) return;
    written[offset] = written[offset + 1] = written[offset + 2] = written[offset + 3] = 1;
  }
}

/** Reads the value of one type at an offset the caller has checked to lie inside the buffer. */
export type MemoryReader = (memory: BoundMemory, offset: number) => Value;

/** Writes the value of one type at an offset the caller has checked to lie inside the buffer. */
export type MemoryWriter = (memory: BoundMemory, offset: number, value: Value) => void;

type LaneReader = (view: DataView, offset: number) => number | boolean;
type LaneWriter = (view: DataView, offset: number, value: number | boolean) => void;

const LANE_READERS: Readonly<Partial<Record<GlslScalar, LaneReader>>> = {
  float: (view, offset) => view.getFloat32(offset, true),
  int: (view, offset) => view.getInt32(offset, true),
  bool: (view, offset) => view.getUint32(offset, true) !== 0,
};

const readUint: LaneReader = (view, offset) => view.getUint32(offset, true);

const LANE_WRITERS: Readonly<Partial<Record<GlslScalar, LaneWriter>>> = {
  float: (view, offset, value) => view.setFloat32(offset, value as number, true),
  int: (view, offset, value) => view.setInt32(offset, value as number, true),
  bool: (view, offset, value) => view.setUint32(offset, value ? 1 : 0, true),
};

const writeUint: LaneWriter = (view, offset, value) => view.setUint32(offset, value as number, true);

/** The reader of a value of `type`, built once so a read branches on the type no more. */
function newReader(type: MemoryType): MemoryReader {
  switch (type.kind) {
    case 'lanes': {
      const read = LANE_READERS[type.scalar] ?? readUint;
      const { lanes } = type;
      const stride = laneStrideOf(type);
      if (lanes === 1) return (memory, offset) => read(memory.view, offset);
      return (memory, offset) => {
        const out = new Array<Value>(lanes);
        for (let index = 0; index < lanes; index++) out[index] = read(memory.view, offset + index * stride);
        return out;
      };
    }
    case 'matrix': {
      const { columns, rows, columnStride, rowStride } = type;
      return (memory, offset) => {
        const out = new Array<number>(columns * rows);
        for (let column = 0; column < columns; column++)
          for (let row = 0; row < rows; row++)
            out[column * rows + row] = memory.view.getFloat32(
              offset + column * columnStride + row * rowStride,
              true
            );
        return out;
      };
    }
    case 'struct': {
      const members = type.members.map((member) => ({ offset: member.offset, read: readerOf(member.type) }));
      return (memory, offset) => {
        const out = new Array<Value>(members.length);
        for (let index = 0; index < members.length; index++) {
          const member = members[index]!;
          out[index] = member.read(memory, offset + member.offset);
        }
        return out;
      };
    }
    default: {
      const readElement = readerOf(type.element);
      const { stride } = type;
      return (memory, offset) => {
        const length = memory.lengthOf(offset, type);
        const out = new Array<Value>(length);
        for (let index = 0; index < length; index++)
          out[index] = readElement(memory, offset + index * stride);
        return out;
      };
    }
  }
}

/** The writer of a value of `type`, built once; it marks each lane it writes. */
function newWriter(type: MemoryType): MemoryWriter {
  switch (type.kind) {
    case 'lanes': {
      const write = LANE_WRITERS[type.scalar] ?? writeUint;
      const { lanes } = type;
      const stride = laneStrideOf(type);
      if (lanes === 1)
        return (memory, offset, value) => {
          write(memory.view, offset, value as number);
          memory.markLane(offset);
        };
      return (memory, offset, value) => {
        for (let index = 0; index < lanes; index++) {
          write(memory.view, offset + index * stride, (value as number[])[index]!);
          memory.markLane(offset + index * stride);
        }
      };
    }
    case 'matrix': {
      const { columns, rows, columnStride, rowStride } = type;
      return (memory, offset, value) => {
        for (let column = 0; column < columns; column++)
          for (let row = 0; row < rows; row++) {
            const at = offset + column * columnStride + row * rowStride;
            memory.view.setFloat32(at, (value as number[])[column * rows + row]!, true);
            memory.markLane(at);
          }
      };
    }
    case 'struct': {
      const members = type.members.map((member) => ({ offset: member.offset, write: writerOf(member.type) }));
      return (memory, offset, value) => {
        for (let index = 0; index < members.length; index++) {
          const member = members[index]!;
          member.write(memory, offset + member.offset, (value as Value[])[index]!);
        }
      };
    }
    default: {
      const writeElement = writerOf(type.element);
      const { stride } = type;
      return (memory, offset, value) => {
        const elements = value as Value[];
        const count = Math.min(elements.length, memory.lengthOf(offset, type));
        for (let index = 0; index < count; index++)
          writeElement(memory, offset + index * stride, elements[index]!);
      };
    }
  }
}

/** The reader of each memory type, built once: a struct nested twice over is built once a level. */
export const readerOf = perObject(newReader);

/** The writer of each memory type, built once, as `readerOf`. */
export const writerOf = perObject(newWriter);
