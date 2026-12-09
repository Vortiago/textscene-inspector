import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first frame that draws a scattering surface, keeping three's TSL off the first paint. */
export const loadScatteringDraw = memoisedImport(async () => {
  const [{ scatterSubsurface }, { ScatteringBuffers }] = await Promise.all([
    import('../../shaders/effects/subsurfaceScattering/scatterSubsurface.js'),
    import('../../shaders/effects/subsurfaceScattering/scatteringBuffers.js'),
  ]);
  return { scatterSubsurface, ScatteringBuffers };
});

/** The passes and buffers of the scattering, once their module has loaded. */
export type ScatteringDraw = Awaited<ReturnType<typeof loadScatteringDraw>>;
