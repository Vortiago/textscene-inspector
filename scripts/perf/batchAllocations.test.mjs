import { describe, expect, it } from 'vitest';
import { sampleBatches } from './batchAllocations.mjs';

describe('heap samples for CPU workloads', () => {
  it('runs the exact frame sequence and normalizes the sampled sites per batch', async () => {
    const retained = [];
    const result = await sampleBatches((frame) => {
      retained.push({ frame, values: Array.from({ length: 4096 }, (_, i) => i + frame) });
    }, 4);
    expect(retained.map((row) => row.frame)).toEqual([0, 1, 2, 3]);
    expect(result.samples).toBeGreaterThan(0);
    expect(result.bytesPerBatch).toBeGreaterThan(0);
    expect(result.sites.reduce((sum, site) => sum + site.bytesPerBatch, 0)).toBe(result.bytesPerBatch);
  });

  it('releases the sampling session when a workload throws', async () => {
    await expect(
      sampleBatches(() => {
        throw new Error('draw failed');
      }, 4)
    ).rejects.toThrow('draw failed');
    await expect(sampleBatches(() => {}, 1)).resolves.toHaveProperty('sites');
  });
});
