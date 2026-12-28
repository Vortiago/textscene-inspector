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
