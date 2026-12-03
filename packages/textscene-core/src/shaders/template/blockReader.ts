import { add, bitAnd, int, mul, shiftRight } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { intNode, swizzles, tsl } from '../language/compositeParts.js';
import { CONSTRUCTORS, floatNode } from '../language/emitConstant.js';
import { element } from '../language/emitOperation.js';
import type { ArrayValue, StructValue, Value } from '../language/emitValue.js';
import type { StructMember, StructNode } from '../language/shaderTree.js';
import { vectorType, type ScalarKind } from '../language/types.js';
import { flatSlot, SLOT_WORDS, type BlockRow, type Element } from '../uniforms/uniformBlock.js';
import { LANE_OF_BITS } from '../uniforms/uniformNodes.js';
import {
  blockLayout,
  columnStride,
  elementStride,
  type BlockPacking,
  type PlacedMember,
} from './blockLayout.js';
import { elementOf, glslShapeOf } from './glslTypes.js';

/** A word as `4 * (row + slots) + words`, the first dynamic step of whole slots kept as `row`. */
type SlotIndex = { readonly row?: BlockRow; readonly slots?: Node; readonly words: number };
type Index = SlotIndex | { readonly dynamicWords: Node };

export { flatSlot, type Element } from '../uniforms/uniformBlock.js';

/** A member of a block, which may be the array of no size that ends a `buffer` block. */
export type BlockMember = StructMember & { readonly isRuntimeSized?: boolean };

/** The `uvec4` slot at `index` of the place a block's words live, counted from `row` when given. */
export type SlotRead = (index: Element, row?: BlockRow) => Node;

/** A block's instance as the stage reads it: each member at its offset, from slots of four words. */
export function blockValue(
  members: readonly BlockMember[],
  packing: BlockPacking,
  structOf: (type: string) => StructNode | undefined,
  slot: SlotRead
): StructValue {
  return new BlockReader(packing, structOf, slot).struct(members, { words: 0 });
}

class BlockReader {
  constructor(
    private readonly packing: BlockPacking,
    private readonly structOf: (type: string) => StructNode | undefined,
    readonly slot: SlotRead
  ) {}

  struct(members: readonly BlockMember[], word: Index): StructValue {
    // An array of no size ends the block, so one element places it with an array's alignment and stride.
    const sized = members.map((member) => (member.isRuntimeSized ? { ...member, arraySize: 1 } : member));
    const layout = blockLayout(sized, this.packing, this.structOf);
    return {
      kind: 'struct',
      members: new Map(
        layout.members.map((member, index) => [member.name, this.member(member, members[index]!, word)])
      ),
    };
  }

  private member(placed: PlacedMember, member: BlockMember, base: Index): Value {
    const start = plus(base, placed.offset / 4);
    if (placed.arraySize === undefined) return this.read(placed.type, start);
    return {
      kind: 'array',
      count: member.isRuntimeSized ? Number.POSITIVE_INFINITY : placed.arraySize,
      element: (index) => this.read(placed.type, stepped(start, index, placed.stride / 4)),
    } satisfies ArrayValue;
  }

  /** One value of `type` whose first word is `word`. */
  private read(type: string, word: Index): Value {
    const struct = this.structOf(type);
    if (struct) return this.struct(struct.members, word);
    const element = elementOf(type);
    if (element.arraySize !== undefined) {
      const strideWords = elementStride(element.type, this.packing, this.structOf) / 4;
      return {
        kind: 'array',
        count: element.arraySize,
        element: (index) => this.read(element.type, stepped(word, index, strideWords)),
      } satisfies ArrayValue;
    }
    const shape = glslShapeOf(type);
    if (!shape || shape.scalar === 'float16')
      throw new Error(`expected a 32-bit value type in a block, got ${type}`);
    const scalar = shape.scalar;
    if (shape.columns === 1) return this.vector(scalar, shape.rows, word);
    const columnWords = columnStride(shape.rows, this.packing) / 4;
    return squareMatrix(shape.columns, shape.rows, (column) =>
      this.vector(scalar, shape.rows, plus(word, column * columnWords))
    );
  }

  private vector(scalar: ScalarKind, lanes: number, word: Index): Node {
    const one = 'words' in word ? oneSlot(word, lanes) : undefined;
    const lane = (index: number) =>
      one ? swizzles(one.read(this.slot))['xyzw'[one.lane + index]! as 'x'] : this.word(plus(word, index));
    const parts = Array.from({ length: lanes }, (_, index) => LANE_OF_BITS[scalar](lane(index)));
    return lanes === 1 ? parts[0]! : CONSTRUCTORS[vectorType(scalar, lanes)]!(...parts);
  }

  /** The word at `index`: lane `index & 3` of slot `index >> 2`. */
  private word(index: Index): Node {
    if ('words' in index) {
      const lane = index.words % SLOT_WORDS;
      return swizzles(this.slot(slotOf(index), index.row))['xyzw'[lane]! as 'x'];
    }
    const slot = tsl(shiftRight)(index.dynamicWords, intNode(Math.log2(SLOT_WORDS)));
    return element(this.slot(slot), tsl(bitAnd)(index.dynamicWords, intNode(SLOT_WORDS - 1)));
  }
}

/** `base + words`. */
function plus(base: Index, words: number): Index {
  if (words === 0) return base;
  if ('words' in base) return { ...base, words: base.words + words };
  return { dynamicWords: tsl(add)(base.dynamicWords, intNode(words)) };
}

/** `base + index * stride` in words, whole slots while the stride is. */
function stepped(base: Index, index: Element, stride: number): Index {
  if (typeof index === 'number') return plus(base, index * stride);
  const steps = tsl(int)(index);
  if ('words' in base && stride % SLOT_WORDS === 0) {
    if (!base.row && !base.slots)
      return { words: base.words, row: { index: steps, slots: stride / SLOT_WORDS } };
    const slots = tsl(mul)(steps, intNode(stride / SLOT_WORDS));
    return { ...base, slots: base.slots ? tsl(add)(base.slots, slots) : slots };
  }
  return { dynamicWords: tsl(add)(wordsOf(base), tsl(mul)(steps, intNode(stride))) };
}

function wordsOf(index: Index): Node {
  if (!('words' in index)) return index.dynamicWords;
  const words = intNode(index.words);
  const slots = flatSlot(index.slots ?? 0, index.row);
  if (slots === 0) return words;
  return tsl(add)(tsl(mul)(typeof slots === 'number' ? intNode(slots) : slots, intNode(SLOT_WORDS)), words);
}

/** The slot of a word of the first form past its row: a constant, or an `int` node. */
function slotOf(index: SlotIndex): Element {
  const constant = Math.floor(index.words / SLOT_WORDS);
  if (!index.slots) return constant;
  return constant === 0 ? index.slots : tsl(add)(index.slots, intNode(constant));
}

/** The one slot `lanes` words from `word` lie in, read once, or nothing when they cross a slot. */
function oneSlot(word: SlotIndex, lanes: number) {
  const lane = word.words % SLOT_WORDS;
  if (lane + lanes > SLOT_WORDS) return undefined;
  let read: Node | undefined;
  return { lane, read: (slot: SlotRead) => (read ??= slot(slotOf(word), word.row)) };
}

/** A non-square matrix as `withSquareMatrices` holds it: the square of its larger side, zero outside it. */
function squareMatrix(columns: number, rows: number, column: (index: number) => Node): Node {
  const size = Math.max(columns, rows);
  const zero = floatNode(0);
  const padded = (index: number) => {
    if (index >= columns) return CONSTRUCTORS[`vec${size}`]!(zero);
    const read = column(index);
    return rows === size ? read : CONSTRUCTORS[`vec${size}`]!(read, ...Array<Node>(size - rows).fill(zero));
  };
  return CONSTRUCTORS[`mat${size}`]!(...Array.from({ length: size }, (_, index) => padded(index)));
}
