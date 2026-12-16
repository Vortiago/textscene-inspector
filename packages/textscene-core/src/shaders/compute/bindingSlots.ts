import type { ComputeBinding, ComputeDispatch } from './dispatchTypes.js';

/** A set and binding a program declares; declarations at one binding alias one resource. */
export interface BindingSlot {
  readonly set: number;
  readonly binding: number;
}

export const keyOf = ({ set, binding }: BindingSlot) => `${set}:${binding}`;

/** `drafts` numbered in order, and the distinct bindings they sit at, each in order of first use. */
export function numberedResources<Draft extends BindingSlot>(drafts: readonly Draft[]) {
  const slotOfKey = new Map<string, number>();
  const slots: BindingSlot[] = [];
  const resources = drafts.map((draft, index) => {
    const key = keyOf(draft);
    if (!slotOfKey.has(key)) {
      slotOfKey.set(key, slots.length);
      slots.push({ set: draft.set, binding: draft.binding });
    }
    return { ...draft, index, slot: slotOfKey.get(key)! };
  });
  return { resources, slots };
}

/** What the dispatch binds at each of the program's slots, in slot order; nothing where it binds none. */
export function bindingsBySlot(
  slots: readonly BindingSlot[],
  dispatch: Pick<ComputeDispatch, 'bindings'>
): (ComputeBinding | undefined)[] {
  const byKey = new Map<string, ComputeBinding>();
  // Godot takes the first uniform at a binding (rendering_device.cpp:3723).
  for (const binding of dispatch.bindings) if (!byKey.has(keyOf(binding))) byKey.set(keyOf(binding), binding);
  return slots.map((slot) => byKey.get(keyOf(slot)));
}
