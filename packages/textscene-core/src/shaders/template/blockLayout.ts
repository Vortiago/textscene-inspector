import { perObject } from '@textscene/utils/perObject';
import type { StructMember, StructNode } from '../language/shaderTree.js';
import { elementOf, glslShapeOf } from './glslTypes.js';

/** The two packings of a block (GLSL 4.50, section 7.6.2.2). */
export type BlockPacking = 'std140' | 'std430';

/** How a matrix lies in a block: `column_major` is an array of its columns, `row_major` of its rows. */
export type MatrixOrder = 'column_major' | 'row_major';

/** A struct member that may carry its own matrix order, offset and align, as a block member does. */
export interface OrderedMember extends StructMember {
  readonly matrixOrder?: MatrixOrder;
  /** The byte offset a `layout(offset = n)` forces. */
  readonly offset?: number;
  /** The alignment a `layout(align = n)` raises the member's to. */
  readonly align?: number;
}

/** A member whose `offset` is no multiple of its alignment, which glslang refuses. */
export class MisplacedMemberError extends Error {
  constructor(
    readonly memberName: string,
    readonly offset: number,
    readonly alignment: number
  ) {
    super(`member ${memberName} at offset ${offset} is no multiple of its alignment ${alignment}`);
    this.name = 'MisplacedMemberError';
  }
}

/** A member at its byte offset, with the stride of each element when it is an array. */
export interface PlacedMember extends OrderedMember {
  readonly offset: number;
  readonly stride: number;
}

/** The members of a block or struct at their offsets, and the bytes it takes, rounded to its alignment. */
export interface Layout {
  readonly members: readonly PlacedMember[];
  readonly alignment: number;
  readonly size: number;
}

/** The structs a program declares by name, a block's type among them. */
export type StructOf = (type: string) => StructNode | undefined;

/** A vec4's alignment: std140 rounds an array element and a struct up to it (rule 4 and rule 9). */
const VEC4_ALIGNMENT = 16;

/**
 * The layout of `members` packed as `packing` (rules 1 to 10).
 * @notPerFrame a shader lays out a block once when it compiles
 */
export function blockLayout(
  members: readonly OrderedMember[],
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder = 'column_major'
): Layout {
  const placed: PlacedMember[] = [];
  let end = 0;
  let size = 0;
  let alignment = packing === 'std140' ? VEC4_ALIGNMENT : 4;
  for (const member of members) {
    const one = placement(member, packing, structOf, order);
    if (member.offset !== undefined && member.offset % one.alignment !== 0)
      throw new MisplacedMemberError(member.name, member.offset, one.alignment);
    const offset = roundUp(member.offset ?? end, Math.max(one.alignment, member.align ?? 0));
    placed.push({ ...member, offset, stride: one.stride });
    end = offset + one.size;
    size = Math.max(size, end);
    alignment = Math.max(alignment, one.alignment);
  }
  return { members: placed, alignment, size: roundUp(size, alignment) };
}

/** Each struct laid out once per program, packing and order: nested structs would repeat it per level. */
const structLayoutsOf = perObject((_structOf: StructOf) => new Map<string, Layout>());

function structLayout(
  type: string,
  struct: StructNode,
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder
): Layout {
  const layouts = structLayoutsOf(structOf);
  const key = `${type} ${packing} ${order}`;
  let layout = layouts.get(key);
  if (!layout) layouts.set(key, (layout = blockLayout(struct.members, packing, structOf, order)));
  return layout;
}

interface Placement {
  readonly alignment: number;
  /** The bytes between two elements of an array, or the size of one value. */
  readonly stride: number;
  readonly size: number;
}

function placement(
  member: OrderedMember,
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder = 'column_major'
): Placement {
  const one = valuePlacement(member.type, packing, structOf, member.matrixOrder ?? order);
  if (member.arraySize === undefined) return one;
  const alignment = packing === 'std140' ? roundUp(one.alignment, VEC4_ALIGNMENT) : one.alignment;
  const stride = roundUp(one.size, alignment);
  return { alignment, stride, size: stride * member.arraySize };
}

function valuePlacement(
  type: string,
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder
): Placement {
  const struct = structOf(type);
  if (struct) {
    const layout = structLayout(type, struct, packing, structOf, order);
    return { alignment: layout.alignment, stride: layout.size, size: layout.size };
  }
  const element = elementOf(type);
  if (element.arraySize !== undefined) {
    const array = placement({ name: '', ...element }, packing, structOf, order);
    return { alignment: array.alignment, stride: array.size, size: array.size };
  }
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type or a struct in a block, got ${type}`);
  const vector = vectorPlacement(shape.rows);
  if (shape.columns === 1) return vector;
  // Rules 5 and 10: a matrix is an array of its columns, or of its rows when it is row-major.
  const [lanes, count] = order === 'row_major' ? [shape.columns, shape.rows] : [shape.rows, shape.columns];
  const vectors = placement({ name: '', type: `vec${lanes}`, arraySize: count }, packing, structOf);
  return { alignment: vectors.alignment, stride: vectors.size, size: vectors.size };
}

/** The bytes between two elements of an array of `type`, which may be an array itself: `vec4[6]`. */
export function elementStride(
  type: string,
  packing: BlockPacking,
  structOf: StructOf,
  order: MatrixOrder = 'column_major'
): number {
  return placement({ name: '', type, arraySize: 1 }, packing, structOf, order).stride;
}

/**
 * The bytes between two vectors of `lanes` lanes in a matrix: rule 5 packs a matrix as an array of vectors.
 * @notPerFrame a shader lays out a block once when it compiles
 */
export function columnStride(lanes: number, packing: BlockPacking): number {
  return placement({ name: '', type: `vec${lanes}`, arraySize: 1 }, packing, () => undefined).stride;
}

/** Rules 1 to 3: a scalar takes 4 bytes, a vec2 aligns to 8, and a vec3 and a vec4 to 16. */
function vectorPlacement(lanes: number): Placement {
  const size = lanes * 4;
  const alignment = lanes === 3 ? VEC4_ALIGNMENT : size;
  return { alignment, stride: size, size };
}

/** @perFrame */
export const roundUp = (value: number, alignment: number) => Math.ceil(value / alignment) * alignment;
