import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first Environment that draws an occlusion, which keeps three's TSL off the first paint. */
export const loadOcclusionDraw = memoisedImport(async () => {
  const [{ generateOcclusion }, { OcclusionBuffers }] = await Promise.all([
    import('../../shaders/effects/occlusion/generateOcclusion.js'),
    import('../../shaders/effects/occlusion/occlusionBuffers.js'),
  ]);
  return { generateOcclusion, OcclusionBuffers };
});

/** The passes and buffers of an occlusion, once their module has loaded. */
export type OcclusionDraw = Awaited<ReturnType<typeof loadOcclusionDraw>>;
