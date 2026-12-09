import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first Environment that draws SSAO or SSIL, keeping three's TSL off the first paint. */
export const loadDepthDraw = memoisedImport(async () => {
  const [{ downsampleDepth }, { ScreenSpaceDepthBuffers }] = await Promise.all([
    import('../../shaders/effects/screenSpaceDepth/downsampleDepth.js'),
    import('../../shaders/effects/screenSpaceDepth/screenSpaceDepthBuffers.js'),
  ]);
  return { downsampleDepth, ScreenSpaceDepthBuffers };
});

/** The downsample and buffers of the linear depth, once their module has loaded. */
export type DepthDraw = Awaited<ReturnType<typeof loadDepthDraw>>;
