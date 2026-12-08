import { memoisedImport } from '../../resources/memoisedImport.js';

/** Imported with the first Environment that traces a reflection, keeping three's TSL off the first paint. */
export const loadReflectionDraw = memoisedImport(async () => {
  const [{ generateReflection, copyLastFrame }, { ReflectionBuffers }] = await Promise.all([
    import('../../shaders/effects/reflection/generateReflection.js'),
    import('../../shaders/effects/reflection/reflectionBuffers.js'),
  ]);
  return { generateReflection, copyLastFrame, ReflectionBuffers };
});

/** The passes and buffers of a reflection, once their module has loaded. */
export type ReflectionDraw = Awaited<ReturnType<typeof loadReflectionDraw>>;
