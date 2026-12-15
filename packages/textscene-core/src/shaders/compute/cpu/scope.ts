import type { Value } from './lanes.js';
import type { MemoryType } from './memory.js';

/** What a name stands for where the code reads it. */
export type Binding =
  | { readonly kind: 'local'; readonly slot: number }
  | { readonly kind: 'global'; readonly slot: number }
  | { readonly kind: 'shared'; readonly slot: number }
  | { readonly kind: 'constant'; readonly value: Value }
  /** A buffer member or block; the push constant block is the memory after the program's resources. */
  | { readonly kind: 'memory'; readonly resource: number; readonly offset: number; readonly type: MemoryType }
  /** An image or texture; a parameter given an element of an image array holds its index at `elementSlot`. */
  | { readonly kind: 'image'; readonly resource: number; readonly elementSlot?: number }
  | { readonly kind: 'sampler'; readonly resource: number }
  | { readonly kind: 'built-in'; readonly name: string };

/** A block of names; a name not here is looked up in the enclosing block. */
export class Scope {
  private readonly names = new Map<string, Binding>();

  constructor(private readonly parent?: Scope) {}

  declare(name: string, binding: Binding): void {
    this.names.set(name, binding);
  }

  lookup(name: string): Binding | undefined {
    return this.names.get(name) ?? this.parent?.lookup(name);
  }

  child(): Scope {
    return new Scope(this);
  }
}
