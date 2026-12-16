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

/**
 * What the dispatch binds at each of the program's slots, in slot order; nothing where it binds none.
 * @canonical The binding a compute dispatch gives at each program slot
 */
export function bindingsBySlot(
  slots: readonly BindingSlot[],
  dispatch: Pick<ComputeDispatch, 'bindings'>
): (ComputeBinding | undefined)[] {
  const slotAt = new Map<number, Map<number, number>>();
  slots.forEach(({ set, binding }, index) => {
    let bindings = slotAt.get(set);
    if (!bindings) slotAt.set(set, (bindings = new Map()));
    bindings.set(binding, index);
  });
  const bound: (ComputeBinding | undefined)[] = slots.map(() => undefined);
  // Godot takes the first uniform at a binding (rendering_device.cpp:3723), and ignores one at no slot.
  for (const binding of dispatch.bindings) {
    const index = slotAt.get(binding.set)?.get(binding.binding);
    if (index !== undefined) bound[index] ??= binding;
  }
  return bound;
}

/** The bytes `bindings` hold in buffers and images, every field counted: a worker clones each. */
export function bindingBytesOf(bindings: readonly ComputeBinding[]): number {
  let bytes = 0;
  for (const { buffer, image, images } of bindings) {
    bytes += (buffer?.byteLength ?? 0) + (image?.bytes.byteLength ?? 0);
    for (const element of images ?? []) bytes += element.bytes.byteLength;
  }
  return bytes;
}
