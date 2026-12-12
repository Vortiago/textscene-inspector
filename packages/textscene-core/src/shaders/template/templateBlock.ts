import {
  isArrayValue,
  isStructValue,
  uniformView,
  type ArrayValue,
  type StructValue,
  type Value,
} from '../language/emitValue.js';
import type { StructMember, StructNode } from '../language/shaderTree.js';
import { BlockWords, SLOT_BYTES, UniformBlockNode, type BlockWordsOf } from '../uniforms/uniformBlock.js';
import { blockLayout, columnStride, type PlacedMember } from './blockLayout.js';
import { blockValue } from './blockReader.js';
import { elementOf, glslShapeOf } from './glslTypes.js';
import { initialValue } from './initialValue.js';

/** A uniform block's packing: WebGL 2 reads a uniform block at std140. */
const PACKING = 'std140';

/** A member a binding writes: one value, or the values of an array that a binding splices in. */
export type BlockMemberWriter = { value: unknown } | { readonly array: unknown[] };

/** Writes a member's current value into the words, and answers whether a word changed. */
type Leaf = (words: BlockWords) => boolean;

/** A template uniform block in a buffer of its own, uploaded when its words change, as Godot binds one. */
export class TemplateBlock {
  readonly node: UniformBlockNode;
  /** The block's instance as the stage reads it. */
  readonly value: StructValue;
  /** Each member a binding writes, by `prefix.member`, a struct's member by `prefix.member.field`. */
  readonly writers = new Map<string, BlockMemberWriter>();
  private readonly leaves: Leaf[] = [];
  private readonly packed: BlockWords;

  /**
   * An empty `prefix` names each member by its own name, as a uniform of the default block.
   * @notPerFrame a block builds its leaves once, when its draw is built
   */
  constructor(
    readonly prefix: string,
    readonly members: readonly StructMember[],
    private readonly structOf: (type: string) => StructNode | undefined
  ) {
    const layout = blockLayout(members, PACKING, structOf);
    const slots = Math.max(1, layout.size / SLOT_BYTES);
    this.node = new UniformBlockNode(slots);
    this.packed = new BlockWords(slots);
    this.node.wordsOf = () => this.words();
    const read = blockValue(members, PACKING, structOf, (index, row) => this.node.slot(index, row));
    this.value = asUniformView(read) as StructValue;
    this.place(prefix, layout.members, 0);
  }

  /** A block of the same layout, whose words the draws of many blocks can share. */
  sameLayout(): TemplateBlock {
    return new TemplateBlock(this.prefix, this.members, this.structOf);
  }

  /** Binds the words `wordsOf` answers before each draw, in place of the block's own. */
  readEachDraw(wordsOf: BlockWordsOf): void {
    this.node.wordsOf = wordsOf;
  }

  /** The words of the members' current values, at a new version when one changed. */
  words(): BlockWords {
    let isChanged = false;
    for (let index = 0; index < this.leaves.length; index++)
      isChanged = this.leaves[index]!(this.packed) || isChanged;
    if (isChanged) this.packed.version += 1;
    return this.packed;
  }

  private place(prefix: string, members: readonly PlacedMember[], baseBytes: number): void {
    for (const member of members) {
      const name = prefix ? `${prefix}.${member.name}` : member.name;
      const word = (baseBytes + member.offset) / 4;
      const struct = this.structOf(member.type);
      if (struct && member.arraySize === undefined) {
        this.place(
          name,
          blockLayout(struct.members, PACKING, this.structOf).members,
          baseBytes + member.offset
        );
      } else if (struct) {
        for (const field of blockLayout(struct.members, PACKING, this.structOf).members) {
          if (field.arraySize !== undefined)
            throw new Error(`expected a value-type field in the struct array ${name}, got ${field.name}[]`);
          this.array(
            `${name}.${field.name}`,
            field,
            member.arraySize!,
            word + field.offset / 4,
            member.stride / 4
          );
        }
      } else if (member.arraySize !== undefined) {
        this.array(name, member, member.arraySize, word, member.stride / 4);
      } else {
        this.one(name, member.type, word);
      }
    }
  }

  private one(name: string, type: string, word: number): void {
    const writer = { value: initialValue(type) };
    const write = valueWriter(type);
    this.writers.set(name, writer);
    this.leaves.push((words) => write(words, word, writer.value));
  }

  private array(name: string, member: StructMember, count: number, word: number, strideWords: number): void {
    if (this.structOf(member.type) || elementOf(member.type).arraySize !== undefined)
      throw new Error(`expected a value-type member in an array of a block, got ${member.type} ${name}`);
    const writer = { array: new Array<unknown>(count).fill(undefined) };
    const write = valueWriter(member.type);
    this.writers.set(name, writer);
    this.leaves.push((words) => {
      let isChanged = false;
      for (let index = 0; index < count; index++)
        isChanged = write(words, word + index * strideWords, writer.array[index]) || isChanged;
      return isChanged;
    });
  }
}

/**
 * Writes a value of `type` from `word`: a matrix column starts a slot, and a missing value is zeros.
 * @notPerFrame it builds the writer of a member once, with its block
 */
function valueWriter(type: string): (words: BlockWords, word: number, value: unknown) => boolean {
  const shape = glslShapeOf(type);
  if (!shape || shape.scalar === 'float16')
    throw new Error(`expected a 32-bit value type in a block, got ${type}`);
  const { scalar, columns, rows } = shape;
  const columnWords = columns === 1 ? 0 : columnStride(rows, PACKING) / 4;
  return (words, word, value) => {
    const lanes = lanesOf(value, columns, rows);
    const view = scalar === 'float' ? words.floats : words.ints;
    let isChanged = false;
    for (let column = 0; column < columns; column++)
      for (let row = 0; row < rows; row++) {
        const index = word + column * columnWords + row;
        // By bits, not `Math.fround` and `Object.is`: 6x faster on a float, and -0 and NaN compare exactly.
        const was = words.words[index];
        const lane = lanes[column * rows + row] ?? 0;
        view[index] = scalar === 'bool' ? (lane ? 1 : 0) : lane;
        isChanged ||= words.words[index] !== was;
      }
    return isChanged;
  };
}

/** Scratch of `lanesOf`: a lane read back from a call is a heap number, one in a typed array is not. */
const LANES = new Float64Array(16);
const NO_LANES: ArrayLike<number> = [];

/**
 * The lanes of a number, a bool, a vector, a colour, a matrix or a flat array, in place where it can.
 * @perFrame
 */
function lanesOf(value: unknown, columns: number, rows: number): ArrayLike<number> {
  if (typeof value === 'number') return scalarLanes(value);
  if (typeof value === 'boolean') return scalarLanes(value ? 1 : 0);
  if (value === undefined || value === null) return NO_LANES;
  if (Array.isArray(value) || ArrayBuffer.isView(value)) return value as ArrayLike<number>;
  const { elements } = value as { elements?: ArrayLike<number> };
  if (elements) return elements.length === columns * rows ? elements : matrixLanes(elements, columns, rows);
  LANES.fill(0);
  if (typeof (value as { toArray?: unknown }).toArray === 'function')
    (value as { toArray(array: Float64Array, offset: number): unknown }).toArray(LANES, 0);
  else {
    const { x, y, z, w } = value as Partial<Record<'x' | 'y' | 'z' | 'w', number>>;
    LANES[0] = x ?? 0;
    LANES[1] = y ?? 0;
    LANES[2] = z ?? 0;
    LANES[3] = w ?? 0;
  }
  return LANES;
}

/** @perFrame */
function scalarLanes(lane: number): ArrayLike<number> {
  LANES.fill(0);
  LANES[0] = lane;
  return LANES;
}

/** The upper-left `columns` x `rows` of a square matrix of another size. */
function matrixLanes(elements: ArrayLike<number>, columns: number, rows: number): ArrayLike<number> {
  LANES.fill(0);
  const sourceRows = Math.round(Math.sqrt(elements.length));
  for (let column = 0; column < columns; column++)
    for (let row = 0; row < rows; row++)
      LANES[column * rows + row] = elements[column * sourceRows + row] ?? 0;
  return LANES;
}

/** `value` with each struct and array a uniform view, and one element for each constant index. */
function asUniformView(value: Value): Value {
  if (isStructValue(value))
    return uniformView({
      kind: 'struct',
      members: new Map([...value.members].map(([name, member]) => [name, asUniformView(member)])),
    });
  if (!isArrayValue(value)) return value;
  const constant = new Map<number, Value>();
  return uniformView<ArrayValue>({
    kind: 'array',
    count: value.count,
    element: (index) => {
      if (typeof index !== 'number') return value.element(index);
      if (!constant.has(index)) constant.set(index, asUniformView(value.element(index)));
      return constant.get(index)!;
    },
  });
}
