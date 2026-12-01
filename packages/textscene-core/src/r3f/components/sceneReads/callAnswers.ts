import type { NodeHandle } from '../../renderer.js';

/** What `NodeHandle.call` answers: a value, a node, an array of nodes, or null. */
export type CallResult = Awaited<ReturnType<NodeHandle['call']>>;

/** A Variant answer is a frozen `{ type, text }`, so only a node answers `getChildren`. */
export function isNodeHandle(result: CallResult): result is NodeHandle {
  return typeof result === 'object' && result !== null && 'getChildren' in result;
}

/** `Array.isArray` does not narrow a readonly array out of a union. */
export function isNodeArray(result: CallResult): result is readonly NodeHandle[] {
  return Array.isArray(result);
}
