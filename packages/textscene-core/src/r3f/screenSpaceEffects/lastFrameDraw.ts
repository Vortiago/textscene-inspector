import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first Environment that draws SSR or SSIL, keeping three's TSL off the first paint. */
export const loadLastFrameDraw = memoisedImport(async () => {
  const [{ copyLastFrame }, { LastFrameBuffers }] = await Promise.all([
    import('../../shaders/effects/lastFrame/copyLastFrame.js'),
    import('../../shaders/effects/lastFrame/lastFrameBuffers.js'),
  ]);
  return { copyLastFrame, LastFrameBuffers };
});

/** The copy and buffers of the last frame, once their module has loaded. */
export type LastFrameDraw = Awaited<ReturnType<typeof loadLastFrameDraw>>;
