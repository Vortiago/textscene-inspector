import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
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
import { ReaderCopy } from './readerCopy.js';
import { elementOf, glslShapeOf, isSixteenBit } from './glslTypes.js';
import { initialValue } from './initialValue.js';

/** A uniform block's packing: WebGL 2 reads a uniform block at std140. */
const PACKING = 'std140';

/** A member a binding writes: one value, or the values of an array that a binding splices in. */
export type BlockMemberWriter = { value: unknown } | { readonly array: unknown[] };

/** Writes a member's current value and records the range of each changed field. */
type Leaf = (words: BlockWords) => void;

type SharedBlockOf = (frame: NodeFrame) => TemplateBlock | undefined;

const copiesOf = perObject((block: TemplateBlock) =>
  perObject((shared: BlockWords) => new ReaderCopy(shared.slots, block.writers))
);

/** A template uniform block in a buffer of its own, uploaded when its words change, as Godot binds one. */
export class TemplateBlock {
  readonly node: UniformBlockNode;
  /** The block's instance as the stage reads it. */
  readonly value: StructValue;
  /** Each member a binding writes, by `prefix.member`, a struct's member by `prefix.member.field`. */
  readonly writers = new Map<string, BlockMemberWriter>();
  private readonly leaves: Leaf[] = [];
  private readonly packed: BlockWords;
  private shared?: SharedBlockOf;
  private prepareReader?: (frame: NodeFrame) => void;
  private fallback: ReaderCopy | null = null;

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
    this.node.wordsOf = (frame) => {
      if (this.fallback) return this.words();
      return this.shared?.(frame)?.packed ?? this.words();
    };
    const read = blockValue(members, PACKING, structOf, (index, row) => this.node.slot(index, row));
    this.value = asUniformView(read) as StructValue;
    this.place(prefix, layout.members, 0);
  }

  /** A block of the same layout, whose words the draws of many blocks can share. */
  sameLayout(): TemplateBlock {
    return new TemplateBlock(this.prefix, this.members, this.structOf);
  }

  /** Each draw reads the words of its active pass unless the host supplies its own reader. */
  shareEachDraw(shared: SharedBlockOf, prepareReader: (frame: NodeFrame) => void): void {
    this.shared = shared;
    this.prepareReader = prepareReader;
  }

  /** A host can call `words()` for its own copy of the active pass, even during a nested draw. */
  readEachDraw(reader: BlockWordsOf): void {
    // A host can save the previous reader and call it from this one.
    this.node.wordsOf = (frame) => {
      const shared = this.shared?.(frame);
      if (!shared) return reader(frame);
      const copy = copiesOf(this)(shared.packed);
      const outer = this.fallback;
      if (copy === outer) return reader(frame);
      if (outer) copy.save();
      this.fallback = copy;
      try {
        // A later view can reuse the scratch vectors of the binding tables.
        this.prepareReader?.(frame);
        copy.takeValues();
        return reader(frame);
      } finally {
        this.fallback = outer;
        if (outer) copy.restore();
      }
    };
  }

  /**
   * The words of the members' current values, at a new version when one changed.
   * @perFrame
   */
  words(): BlockWords {
    const packed = this.fallback?.words ?? this.packed;
    for (let index = 0; index < this.leaves.length; index++) this.leaves[index]!(packed);
    // A host can shorten a previous upload. The template always writes its full layout.
    if (packed.filledWords !== packed.words.length) packed.refill(packed.words.length);
    else packed.commitChanges();
    return packed;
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
        // eslint-disable-next-line work/nested-loop-spends-work -- the fields are this member's own struct.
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
      for (let index = 0; index < count; index++)
        write(words, word + index * strideWords, writer.array[index]);
    });
  }
}

/**
 * Writes a value of `type` from `word`: a matrix column starts a slot, and a missing value is zeros.
 * @notPerFrame it builds the writer of a member once, with its block
 */
function valueWriter(type: string): (words: BlockWords, word: number, value: unknown) => void {
  const shape = glslShapeOf(type);
  if (!shape || isSixteenBit(shape.scalar))
    throw new Error(`expected a 32-bit value type in a block, got ${type}`);
  const { scalar, columns, rows } = shape;
  const columnWords = columns === 1 ? 0 : columnStride(rows, PACKING) / 4;
  const span = (columns - 1) * columnWords + rows;
  return /** @perFrame */ (words, word, value) => {
    readLanes(value, columns, rows, scalar === 'bool');
    let isChanged = false;
    for (let column = 0; column < columns; column++)
      for (let row = 0; row < rows; row++) {
        const index = word + column * columnWords + row;
        // By bits, not `Math.fround` and `Object.is`: 6x faster on a float, and -0 and NaN compare exactly.
        const was = words.words[index];
        const lane = LANES[column * rows + row]!;
        if (scalar === 'float') words.floats[index] = lane;
        else words.ints[index] = scalar === 'bool' ? (lane ? 1 : 0) : lane;
        isChanged ||= words.words[index] !== was;
      }
    if (isChanged) words.markChanged(word, word + span);
  };
}

// readLanes overwrites the active lanes. A single typed source keeps V8 from boxing each component.
const LANES = new Float64Array(16);

/**
 * A lane range has at most sixteen numbers. A small loop avoids the typed array fill call on each field.
 * @perFrame
 */
function clearLanes(first: number, end: number): void {
  for (let index = first; index < end; index++) LANES[index] = 0;
}

/** @perFrame */
function readLanes(value: unknown, columns: number, rows: number, isBoolean: boolean): void {
  const count = columns * rows;
  if (typeof value === 'number' || typeof value === 'boolean') {
    LANES[0] = Number(value);
    clearLanes(1, count);
    return;
  }
  if (value === undefined || value === null) {
    clearLanes(0, count);
    return;
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value))
    return readFlat(value as ArrayLike<number>, count, isBoolean);
  const { elements } = value as { elements?: ArrayLike<number> };
  if (elements)
    return columns === 1 ? readFlat(elements, count, isBoolean) : readMatrix(elements, columns, rows);
  if (typeof (value as { toArray?: unknown }).toArray === 'function') {
    clearLanes(0, count);
    (value as { toArray(array: Float64Array, offset: number): unknown }).toArray(LANES, 0);
  } else {
    const { x, y, z, w } = value as Partial<Record<'x' | 'y' | 'z' | 'w', number>>;
    LANES[0] = x ?? 0;
    LANES[1] = y ?? 0;
    LANES[2] = z ?? 0;
    LANES[3] = w ?? 0;
    clearLanes(4, count);
  }
}

/** @perFrame */
function readFlat(source: ArrayLike<number>, count: number, isBoolean: boolean): void {
  // Test the original value before the typed store coerces it to a number.
  if (isBoolean) {
    for (let index = 0; index < count; index++) LANES[index] = source[index] ? 1 : 0;
  } else {
    for (let index = 0; index < count; index++) LANES[index] = source[index] ?? 0;
  }
}

/**
 * Copy the upper left of a square source, padding with zeros. Flat lists follow the member's order.
 * @perFrame
 */
function readMatrix(elements: ArrayLike<number>, columns: number, rows: number): void {
  const count = columns * rows;
  if (elements.length === count) {
    // Keep this numeric read apart from readFlat's mixed arrays. V8 boxed matrix lanes at the shared site.
    for (let index = 0; index < count; index++) LANES[index] = elements[index] ?? 0;
    return;
  }
  const side = Math.sqrt(elements.length);
  if (!Number.isInteger(side)) return readFlat(elements, count, false);
  clearLanes(0, count);
  for (let column = 0; column < Math.min(side, columns); column++)
    // eslint-disable-next-line work/nested-loop-spends-work -- `Math.min` caps both at a matrix's 4 rows and 4 columns.
    for (let row = 0; row < Math.min(side, rows); row++)
      LANES[column * rows + row] = elements[column * side + row] ?? 0;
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
