/**
 * The one way to read a resource that a property names, from a scene or from a file (ADR-0071):
 * a reader names a reference and a kind, and gets a decoded value or why there is none. The
 * reference tables stay inside this module.
 */

export type { Follow, HeldResource, Read, ResourceKind, ResourceSnapshot, UnavailableReason } from './read';
export { IMPORTED_FILE, optionalReference } from './read';
export type { ScopedReference } from './scopedReference';
export {
  nodeReference,
  projectFileReference,
  referenceHeldBy,
  referenceKey,
  sameReference,
} from './scopedReference';
export { mayName, snapshotOver } from './snapshot';
export { settledRead, type ReadCache } from './settledRead';
export type { NodeRead } from './useNodeResource';
export {
  useNodeReference,
  useNodeResource,
  useReferencedResource,
  useSnapshotHost,
  useSnapshotRead,
} from './useNodeResource';
