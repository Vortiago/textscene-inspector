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
import { BlockInputs, ReaderArray, ReaderCopy } from './readerCopy.js';
import type { DrawHooks } from './templateUniforms.js';
import { elementOf, glslShapeOf, isSixteenBit } from './glslTypes.js';
import { initialValue } from './initialValue.js';

// Give the binding loop the same accessors for all fields, even across different block layouts.
class ValueMember {
  constructor(
    private readonly read: (leaf: number) => BlockInputs,
    private readonly write: (leaf: number) => BlockInputs,
    private readonly index: number,
    private readonly leaf: number
  ) {}

  get value(): unknown {
    return this.read(this.leaf).values[this.index];
  }

  set value(next: unknown) {
    this.write(this.leaf).values[this.index] = next;
  }
}

class ArrayMember {
  private view?: unknown[];

  constructor(
    private readonly expose: (field: number, leaf: number) => unknown[],
    private readonly field: number,
    private readonly leaf: number
  ) {}

  get array(): unknown[] {
    return (this.view ??= this.expose(this.field, this.leaf));
  }
}

/** A uniform block's packing: WebGL 2 reads a uniform block at std140. */
const PACKING = 'std140';

/** A member a binding writes: one value, or the values of an array that a binding splices in. */
export type BlockMemberWriter = { value: unknown } | { readonly array: unknown[] };

/** Writes a member's current value and records the range of each changed field. */
type Leaf = (words: BlockWords, inputs: BlockInputs) => void;

export interface PassBlock {
  readonly layout: TemplateBlock;
  readonly draws: { readonly count: number };
  snapshot?: BlockInputs;
}

export type SharedBlock = Required<PassBlock>;

export interface SharedBlocks {
  block(name: string): SharedBlock | undefined;
}

/** A template uniform block in a buffer of its own, uploaded when its words change, as Godot binds one. */
export class TemplateBlock {
  readonly node: UniformBlockNode;
  /** The block's instance as the stage reads it. */
  readonly value: StructValue;
  /** Each member a binding writes, by `prefix.member`, a struct's member by `prefix.member.field`. */
  readonly writers = new Map<string, BlockMemberWriter>();
  private readonly leaves: Leaf[] = [];
  private readonly packed: BlockWords;
  private readonly direct = new BlockInputs();
  private shared?: string;
  // The layout records the members its tables supply. A material records its own writes and mutable views.
  private directMembers?: boolean[];
  private wrap?: (reader: BlockWordsOf) => BlockWordsOf;
  private copies?: WeakMap<SharedBlock, ReaderCopy>;

  /**
   * An empty `prefix` names each member by its own name, as a uniform of the default block.
   * @notPerFrame a block builds its leaves once, when its draw is built
   */
  constructor(
    readonly prefix: string,
    readonly members: readonly StructMember[],
    private readonly structOf: (type: string) => StructNode | undefined,
    private readonly hooks?: DrawHooks
  ) {
    const layout = blockLayout(members, PACKING, structOf);
    const slots = Math.max(1, layout.size / SLOT_BYTES);
    this.node = new UniformBlockNode(slots);
    this.packed = new BlockWords(slots);
    this.node.wordsOf = (frame) => {
      if (!this.shared || !this.hooks) return this.words();
      const blocks = this.hooks.blocksOf?.(frame);
      const shared = blocks?.block(this.shared);
      if (!shared) return this.pack(this.packed, this.direct);
      if (
        this.hooks.currentBlocks() === blocks ||
        this.copies?.get(shared)?.draw === shared.draws.count ||
        this.needsOwnMembers(shared.layout)
      )
        return this.drawWords(shared);
      return shared.layout.packed;
    };
    const read = blockValue(members, PACKING, structOf, (index, row) => this.node.slot(index, row));
    this.value = asUniformView(read) as StructValue;
    this.place(prefix, layout.members, 0);
  }

  /** A block of the same layout, whose words the draws of many blocks can share. */
  sameLayout(): TemplateBlock {
    const layout = new TemplateBlock(this.prefix, this.members, this.structOf);
    layout.directMembers = [];
    return layout;
  }

  /** Each draw reads the words of its active pass unless the host supplies its own reader. */
  shareEachDraw(name: string): void {
    this.shared = name;
    this.directMembers ??= [];
  }

  /** Keep the inputs before the next view reuses the scratch values of the binding tables. @perFrame */
  packPass(snapshot?: BlockInputs): BlockInputs {
    snapshot ??= new BlockInputs(this.direct);
    snapshot.copy(this.direct);
    this.pack(this.packed, snapshot);
    return snapshot;
  }

  /** A host can save the previous reader and delegate to it from this one. */
  readEachDraw(reader: BlockWordsOf): void {
    const hooks = this.hooks;
    if (!hooks) this.node.wordsOf = reader;
    else {
      this.wrap ??= perObject(
        (read: BlockWordsOf): BlockWordsOf =>
          (frame) =>
            hooks.withFrame(frame, read, hooks.blocksOf?.(frame))
      );
      this.node.wordsOf = this.wrap(reader);
    }
  }

  /** A host can set a field that the pass does not supply, such as Compatibility brightness. @perFrame */
  private needsOwnMembers(layout: TemplateBlock): boolean {
    const own = this.directMembers;
    if (own) {
      for (let i = 0; i < own.length; i++) if (own[i] && !layout.directMembers?.[i]) return true;
    }
    return false;
  }

  /** @perFrame */
  private activeBlock(): SharedBlock | undefined {
    return this.shared ? this.hooks?.currentBlocks()?.block(this.shared) : undefined;
  }

  /** The host can edit a matrix or vector through its getter. @perFrame */
  private hostCopy(shared: SharedBlock): ReaderCopy {
    const snapshot = shared.snapshot;
    const copy = this.copies?.get(shared) ?? this.addCopy(shared, snapshot);
    copy.start(shared.draws.count, snapshot);
    return copy;
  }

  /** @notPerFrame the first access to a named member in each pass slot */
  private addCopy(shared: SharedBlock, inputs: BlockInputs): ReaderCopy {
    const copy = new ReaderCopy(this.packed.slots, inputs);
    this.copies ??= new WeakMap();
    this.copies.set(shared, copy);
    return copy;
  }

  /** @perFrame */
  private readonly scalarInputs = (leaf: number): BlockInputs => {
    const shared = this.activeBlock();
    if (!shared?.layout.directMembers?.[leaf]) return this.direct;
    const copy = this.copies?.get(shared);
    return copy?.draw === shared.draws.count ? copy.inputs : shared.snapshot;
  };

  /** @perFrame */
  private readonly inputs = (leaf: number): BlockInputs => {
    const shared = this.activeBlock();
    if (shared?.layout.directMembers?.[leaf]) return this.hostCopy(shared).inputs;
    if (this.directMembers) this.directMembers[leaf] = true;
    return this.direct;
  };

  /** The words of the members' current values, at a new version when one changed. @perFrame */
  words(): BlockWords {
    const shared = this.activeBlock();
    return shared ? this.drawWords(shared) : this.pack(this.packed, this.direct);
  }

  /** @perFrame */
  private drawWords(shared: SharedBlock): BlockWords {
    const copy = this.hostCopy(shared);
    return this.pack(copy.words, copy.inputs, shared.layout.directMembers);
  }

  /** @perFrame */
  private pack(packed: BlockWords, inputs: BlockInputs, supplied?: readonly boolean[]): BlockWords {
    for (let index = 0; index < this.leaves.length; index++)
      this.leaves[index]!(packed, supplied && !supplied[index] ? this.direct : inputs);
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
    const initial = initialValue(type);
    const index = this.direct.values.push(initial) - 1;
    const read = typeof initial === 'object' ? this.inputs : this.scalarInputs;
    this.writers.set(name, new ValueMember(read, this.inputs, index, this.leaves.length));
    const write = valueWriter(type);
    this.leaves.push((words, inputs) => write(words, word, inputs.values[index]));
  }

  /** @notPerFrame a host can retain the array before the first draw */
  private readonly exposeArray = (field: number, leaf: number): unknown[] => {
    const array = this.direct.arrays[field]!;
    if (this.shared && this.hooks)
      this.hooks.retainArray(new ReaderArray(this.direct, () => this.inputs(leaf), field));
    else if (this.directMembers) this.directMembers[leaf] = true;
    return array;
  };

  private array(name: string, member: StructMember, count: number, word: number, strideWords: number): void {
    if (this.structOf(member.type) || elementOf(member.type).arraySize !== undefined)
      throw new Error(`expected a value-type member in an array of a block, got ${member.type} ${name}`);
    const field = this.direct.arrays.push(new Array<unknown>(count).fill(undefined)) - 1;
    this.writers.set(name, new ArrayMember(this.exposeArray, field, this.leaves.length));
    const write = valueWriter(member.type);
    this.leaves.push((words, inputs) => {
      const array = inputs.arrays[field]!;
      for (let index = 0; index < count; index++) write(words, word + index * strideWords, array[index]);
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
