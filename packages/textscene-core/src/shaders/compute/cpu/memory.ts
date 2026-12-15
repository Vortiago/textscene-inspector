import {
  blockLayout,
  columnStride,
  elementStride,
  type BlockPacking,
  type MatrixOrder,
  type OrderedMember,
} from '../../template/blockLayout.js';
import { elementOf, glslShapeOf, isSixteenBit, type GlslScalar } from '../../template/glslTypes.js';
import { convertedLane, type Value } from './lanes.js';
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
      readonly isRowMajor: boolean;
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

const LANE_BYTES = 4;

/** The bytes between two lanes of a vector in memory. */
export const laneStrideOf = (type: MemoryType & { kind: 'lanes' }) => type.laneStride ?? LANE_BYTES;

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
  if (struct) return structType(struct.members, packing, structOf, order);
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
    isRowMajor,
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

/** The bytes a value of `type` takes, a runtime-sized array none beyond its fixed part. */
export function byteSize(type: MemoryType): number {
  switch (type.kind) {
    case 'lanes':
      return (type.lanes - 1) * laneStrideOf(type) + LANE_BYTES;
    case 'matrix':
      return type.isRowMajor ? type.rows * type.rowStride : type.columns * type.columnStride;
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

  /** A lane out of range reads zero and writes nothing, as robust buffer access does. */
  fits(offset: number, size: number): boolean {
    return offset >= 0 && offset + size <= this.bytes.byteLength;
  }

  loadLane(offset: number, scalar: GlslScalar): number | boolean {
    if (!this.fits(offset, LANE_BYTES)) return scalar === 'bool' ? false : 0;
    switch (scalar) {
      case 'float':
        return this.view.getFloat32(offset, true);
      case 'int':
        return this.view.getInt32(offset, true);
      case 'bool':
        return this.view.getUint32(offset, true) !== 0;
      default:
        return this.view.getUint32(offset, true);
    }
  }

  storeLane(offset: number, scalar: GlslScalar, value: number | boolean): void {
    if (!this.fits(offset, LANE_BYTES)) return;
    this.written?.fill(1, offset, offset + LANE_BYTES);
    if (scalar === 'float') this.view.setFloat32(offset, value as number, true);
    else if (scalar === 'int') this.view.setInt32(offset, value as number, true);
    else this.view.setUint32(offset, convertedLane(scalar, 'uint', value) as number, true);
  }

  load(offset: number, type: MemoryType): Value {
    switch (type.kind) {
      case 'lanes':
        return type.lanes === 1
          ? this.loadLane(offset, type.scalar)
          : this.loadLanes(offset, type, type.lanes);
      case 'matrix': {
        const lanes = new Array<number>(type.columns * type.rows);
        for (let column = 0; column < type.columns; column++)
          for (let row = 0; row < type.rows; row++)
            lanes[column * type.rows + row] = this.loadLane(
              offset + column * type.columnStride + row * type.rowStride,
              'float'
            ) as number;
        return lanes;
      }
      case 'struct':
        return type.members.map((member) => this.load(offset + member.offset, member.type));
      default:
        return Array.from({ length: this.lengthOf(offset, type) }, (_, index) =>
          this.load(offset + index * type.stride, type.element)
        );
    }
  }

  store(offset: number, type: MemoryType, value: Value): void {
    switch (type.kind) {
      case 'lanes':
        if (type.lanes === 1) this.storeLane(offset, type.scalar, value as number);
        else
          (value as Value[]).forEach((lane, index) =>
            this.storeLane(offset + index * laneStrideOf(type), type.scalar, lane as number)
          );
        return;
      case 'matrix':
        (value as number[]).forEach((lane, index) =>
          this.storeLane(
            offset + Math.floor(index / type.rows) * type.columnStride + (index % type.rows) * type.rowStride,
            'float',
            lane
          )
        );
        return;
      case 'struct':
        type.members.forEach((member, index) =>
          this.store(offset + member.offset, member.type, (value as Value[])[index]!)
        );
        return;
      default:
        (value as Value[]).forEach((element, index) =>
          this.store(offset + index * type.stride, type.element, element)
        );
    }
  }

  /** A runtime-sized array holds the whole elements that fit after `offset`. */
  lengthOf(offset: number, type: MemoryType & { kind: 'array' }): number {
    return type.length ?? Math.max(0, Math.floor((this.bytes.byteLength - offset) / type.stride));
  }

  private loadLanes(offset: number, type: MemoryType & { kind: 'lanes' }, count: number): Value[] {
    const lanes = new Array<Value>(count);
    const stride = laneStrideOf(type);
    for (let index = 0; index < count; index++)
      lanes[index] = this.loadLane(offset + index * stride, type.scalar);
    return lanes;
  }
}
