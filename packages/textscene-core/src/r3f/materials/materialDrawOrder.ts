import type { OpaqueDrawKey } from '../../godot/rendering/drawSort';
import { decodeRenderPriority } from '../../resources/materials/material/renderPriority';
import { referenceKey, type ScopedReference } from '../../resources/reading/scopedReference';
import { GODOT_DEFAULT_SOURCE, type SurfaceShaderSource } from '../spatialShader/surfaceShader';

/** Godot's default material, which no scene ranks and which writes priority 0. */
const DEFAULT_MATERIAL_DRAW_ORDER: OpaqueDrawKey = { priority: 0, shaderRank: 0, materialRank: 0 };

/** The priority and the ranks the opaque sort reads for the surface that draws `shaded` for `reference`. */
export function materialDrawOrder(
  reference: ScopedReference | undefined,
  shaded: SurfaceShaderSource
): OpaqueDrawKey {
  // A material that draws the default sorts by the default's key (render_forward_clustered.cpp:4212-4223).
  if (shaded === GODOT_DEFAULT_SOURCE) return DEFAULT_MATERIAL_DRAW_ORDER;
  const ranks = reference?.resources.materialRanks?.get(referenceKey(reference));
  return {
    priority: priorityOf(shaded),
    shaderRank: ranks?.shaderRank ?? 0,
    materialRank: ranks?.materialRank ?? 0,
  };
}

function priorityOf(shaded: SurfaceShaderSource): number {
  if ('baseMaterial' in shaded) return decodeRenderPriority(shaded.baseMaterial.properties);
  return 'shader' in shaded ? shaded.renderPriority : 0;
}
