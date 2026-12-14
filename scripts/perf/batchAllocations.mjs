import { allocationRows, allocationSites } from './heapProfile.mjs';

export const samplingInterval = 2048;

/** Sample a second run after timing. Keep allocations collected during the run in the estimate. */
export async function sampleBatches(step, samples) {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  try {
    await session.post('HeapProfiler.startSampling', {
      samplingInterval,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    for (let i = 0; i < samples; i++) step(i);
    const { profile } = await session.post('HeapProfiler.stopSampling');
    const rows = allocationRows(
      allocationSites(profile),
      ({ functionName, url }) => (url ? { functionName, file: url.split('/').at(-1) } : { functionName }),
      samples
    );
    return {
      samples: profile.samples.length,
      bytesPerBatch: rows.bytesPerFrame,
      sites: rows.sites.map(({ bytesPerFrame, ...site }) => ({ ...site, bytesPerBatch: bytesPerFrame })),
    };
  } finally {
    session.disconnect();
  }
}
