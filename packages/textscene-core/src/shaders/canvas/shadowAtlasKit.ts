import { CanvasShadowAtlas } from './canvasShadowAtlas.js';
import { occluderGeometry } from './canvasOcclusion.js';

/**
 * The atlas parts a lit template draw hands its light pass. The occluder pass links Godot's template,
 * so only the lazy lit draw loads it, not the first paint.
 */
export const SHADOW_ATLAS_KIT = {
  createAtlas: (size: number) => new CanvasShadowAtlas(size),
  occluderGeometry,
};

export type ShadowAtlasKit = typeof SHADOW_ATLAS_KIT;
