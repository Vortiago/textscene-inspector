/**
 * The load options of a GLB that has no import sidecar, whose file name names nothing, and whose
 * images load as they are.
 */
import { importGltfOptions, importLodGeneration } from '../../../../parser/importParser';
import type { GlbLoadOptions } from '../glbProcessing';

export const NO_SIDECAR: GlbLoadOptions = {
  importOptions: { ...importGltfOptions(null), fileName: '' },
  imageImport: async () => null,
  ensuresTangents: true,
  lodGeneration: importLodGeneration(null),
};

export const AS_BONES = {
  ...NO_SIDECAR,
  importOptions: { ...NO_SIDECAR.importOptions, importAsSkeletonBones: true },
};
