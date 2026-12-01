import { CanvasShadowAtlas } from './canvasShadowAtlas.js';
import { occluderGeometry } from './canvasOcclusion.js';

/** The atlas parts a lazy lit draw hands its light pass: the occluder pass is kept out of the first paint. */
export const SHADOW_ATLAS_KIT = {
  createAtlas: (size: number) => new CanvasShadowAtlas(size),
  occluderGeometry,
};

export type ShadowAtlasKit = typeof SHADOW_ATLAS_KIT;
