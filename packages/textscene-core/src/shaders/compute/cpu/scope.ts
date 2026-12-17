import type { NameScope } from '../../language/nameScope.js';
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

/** The names a block of the program sees, each with what it stands for. */
export type Scope = NameScope<Binding>;
