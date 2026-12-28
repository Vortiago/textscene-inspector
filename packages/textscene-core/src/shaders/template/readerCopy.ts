import { truncate } from '@textscene/utils/truncate';
import { BlockWords } from '../uniforms/uniformBlock.js';

interface MutableValue {
  clone(): MutableValue;
  copy(value: MutableValue): void;
}

/** The scene tables lend a draw their scratch vectors, colours and matrices. @perFrame */
function copyOf(value: unknown, previous: unknown): unknown {
  if (typeof value !== 'object' || !value) return value;
  const input = value as MutableValue;
  if (typeof input.clone !== 'function' || typeof input.copy !== 'function') return value;
  if (!previous || previous.constructor !== input.constructor) return input.clone();
  (previous as MutableValue).copy(input);
  return previous;
}

/** @perFrame */
function copyMembers(target: unknown[], source: readonly unknown[], scratch: unknown[]): void {
  truncate(target, source.length);
  for (let i = 0; i < source.length; i++) {
    const value = copyOf(source[i], scratch[i]);
    target[i] = value;
    if (target !== scratch) scratch[i] = value;
  }
}

/** Named uniforms and the packer use the same indices in every copy of a block. */
export class BlockInputs {
  readonly values: unknown[] = [];
  readonly arrays: unknown[][] = [];

  /** @notPerFrame one array of each size for the life of the copy */
  constructor(layout?: BlockInputs) {
    if (layout) for (const array of layout.arrays) this.arrays.push(new Array<unknown>(array.length));
  }

  /** @perFrame */
  copy(source: BlockInputs, scratch: BlockInputs = this): void {
    copyMembers(this.values, source.values, scratch.values);
    for (let i = 0; i < this.arrays.length; i++)
      copyMembers(this.arrays[i]!, source.arrays[i]!, scratch.arrays[i]!);
  }
}

/** A draw that reads or edits a named uniform borrows its own copy of the pass. */
export class ReaderCopy {
  readonly words: BlockWords;
  readonly inputs: BlockInputs;
  // The host can replace an input with its own vector. Never write the next draw into that vector.
  private readonly scratch: BlockInputs;
  draw = -1;

  /** @notPerFrame one copy per material and pass slot that a host edits */
  constructor(slots: number, layout: BlockInputs) {
    this.words = new BlockWords(slots);
    this.inputs = new BlockInputs(layout);
    this.scratch = new BlockInputs(layout);
  }

  /** @perFrame */
  start(draw: number, snapshot: BlockInputs): void {
    if (this.draw === draw) return;
    this.inputs.copy(snapshot, this.scratch);
    this.draw = draw;
  }
}

/** A retained array must keep its identity and its own properties, including sealed indices. */
export class ReaderArray {
  private readonly outer: BlockInputs[] = [];
  private current: BlockInputs;

  /** @notPerFrame only when a host first asks for this array */
  constructor(
    private readonly direct: BlockInputs,
    private readonly inputs: () => BlockInputs,
    private readonly field: number
  ) {
    this.current = direct;
  }

  /** @perFrame */
  enter(depth: number): void {
    const next = this.inputs();
    this.outer[depth] = next;
    this.select(next);
  }

  /** @perFrame */
  leave(depth: number): void {
    truncate(this.outer, depth + 1);
    this.select(this.outer[depth] ?? this.direct);
  }

  /** Move the values into the retained array for the host and the packer. @perFrame */
  private select(next: BlockInputs): void {
    if (this.current === next) return;
    const held = this.current.arrays[this.field]!;
    const incoming = next.arrays[this.field]!;
    exchange(held, incoming);
    this.current.arrays[this.field] = incoming;
    next.arrays[this.field] = held;
    this.current = next;
  }
}

/** A host can delete an index to leave its lanes empty. @perFrame */
function exchange(held: unknown[], incoming: unknown[]): void {
  const previous = held.length;
  const count = incoming.length;
  const length = Math.max(previous, count);
  while (held.length < length) held.push(undefined);
  while (incoming.length < length) incoming.push(undefined);
  for (let i = 0; i < length; i++) {
    const present = i in held;
    const value = held[i];
    if (i in incoming) held[i] = incoming[i];
    else delete held[i];
    if (present) incoming[i] = value;
    else delete incoming[i];
  }
  truncate(held, count);
  truncate(incoming, previous);
}
