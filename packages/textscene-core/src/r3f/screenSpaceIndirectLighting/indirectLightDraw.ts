import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first Environment that draws an indirect light, keeping three's TSL off the first paint. */
export const loadIndirectLightDraw = memoisedImport(async () => {
  const [{ generateIndirectLight }, { IndirectLightBuffers }] = await Promise.all([
    import('../../shaders/effects/indirectLight/generateIndirectLight.js'),
    import('../../shaders/effects/indirectLight/indirectLightBuffers.js'),
  ]);
  return { generateIndirectLight, IndirectLightBuffers };
});

/** The passes and buffers of an indirect light, once their module has loaded. */
export type IndirectLightDraw = Awaited<ReturnType<typeof loadIndirectLightDraw>>;
