import type { OpaqueDrawKey } from '../../godot/rendering/drawSort';
import { decodeRenderPriority } from '../../resources/materials/material/renderPriority';
import { referenceKey, type ScopedReference } from '../../resources/reading/scopedReference';
import type { SurfaceShaderSource } from '../spatialShader/surfaceShader';

/** The priority and the ranks the opaque sort reads for the surface that draws `shaded` for `reference`. */
export function materialDrawOrder(
  reference: ScopedReference | undefined,
  shaded: SurfaceShaderSource
): OpaqueDrawKey {
  const ranks = reference?.resources.materialRanks?.get(referenceKey(reference));
  return {
    priority: 'baseMaterial' in shaded ? decodeRenderPriority(shaded.baseMaterial.properties) : 0,
    shaderRank: ranks?.shaderRank ?? 0,
    materialRank: ranks?.materialRank ?? 0,
  };
}
