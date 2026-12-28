import { BlockWords } from '../uniforms/uniformBlock.js';
import type { BlockMemberWriter } from './templateBlock.js';

/** A host can edit the values it reads and render another view before it returns. */
export class ReaderCopy {
  readonly words: BlockWords;
  private readonly inputs: (Input<number> | Input<'value'>)[] = [];

  /** @notPerFrame one set of inputs for the reader in each pass slot */
  constructor(slots: number, writers: ReadonlyMap<string, BlockMemberWriter>) {
    this.words = new BlockWords(slots);
    for (const writer of writers.values()) {
      if ('value' in writer) this.inputs.push(new Input(writer, 'value'));
      else for (let i = 0; i < writer.array.length; i++) this.inputs.push(new Input(writer.array, i));
    }
  }

  /** Keep each vector, matrix and colour apart from the scratch values of the next draw. @perFrame */
  takeValues(): void {
    for (let i = 0; i < this.inputs.length; i++) this.inputs[i]!.take();
  }

  /** A nested view borrows the named uniforms of the same material. @perFrame */
  save(): void {
    for (let i = 0; i < this.inputs.length; i++) this.inputs[i]!.save();
  }

  /** @perFrame */
  restore(): void {
    for (let i = 0; i < this.inputs.length; i++) this.inputs[i]!.restore();
  }
}

interface MutableValue {
  clone(): MutableValue;
  copy(value: MutableValue): void;
}

class Input<Key extends number | 'value'> {
  private outer: unknown;
  private own?: MutableValue;

  constructor(
    private readonly writer: Record<Key, unknown>,
    private readonly key: Key
  ) {}

  /** @perFrame */
  take(): void {
    const value = this.writer[this.key] as MutableValue | null | undefined;
    if (!value || typeof value.clone !== 'function' || typeof value.copy !== 'function') return;
    if (this.own && this.own.constructor === value.constructor) this.own.copy(value);
    else this.own = value.clone();
    this.writer[this.key] = this.own;
  }

  /** @perFrame */
  save(): void {
    this.outer = this.writer[this.key];
  }

  /** @perFrame */
  restore(): void {
    this.writer[this.key] = this.outer;
    this.outer = undefined;
  }
}
