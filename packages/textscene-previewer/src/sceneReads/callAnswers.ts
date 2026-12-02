import type { NodeHandle } from '@textscene/renderer';

/** What `NodeHandle.call` answers: a value, a node, an array of nodes, or null. */
export type CallResult = Awaited<ReturnType<NodeHandle['call']>>;

/** `Array.isArray` does not narrow a readonly array out of a union. */
export function isNodeArray(result: CallResult): result is readonly NodeHandle[] {
  return Array.isArray(result);
}
