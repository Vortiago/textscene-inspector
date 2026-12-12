import type { ArrayValue, Value } from '../language/emitValue.js';

/** The words under a uniform's value, and the version a write moves. */
interface BitsNode {
  readonly words: Uint32Array;
  readonly version: number;
}

/** The words a uniform's value reads, found through the node graph as the GPU would read them. */
export function bitsNodeOf(value: Value): BitsNode {
  const seen = new Set<unknown>();
  const visit = (item: unknown): BitsNode | undefined => {
    if (!item || typeof item !== 'object' || seen.has(item)) return undefined;
    seen.add(item);
    if ('wordsOf' in item && typeof item.wordsOf === 'function') return item.wordsOf() as BitsNode;
    for (const child of Object.values(item)) {
      const found = visit(child);
      if (found) return found;
    }
    return undefined;
  };
  const node = (value as ArrayValue).kind === 'array' ? (value as ArrayValue).element(0) : value;
  return visit(node)!;
}

/** The words the buffer uploads. */
export const wordsOf = (value: Value): Uint32Array => bitsNodeOf(value).words;
