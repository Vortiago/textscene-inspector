/** @canonical Summarise ordered benchmark samples with nearest-rank percentiles */
export function batchTimes(ms) {
  if (ms.length === 0) throw new Error('Expected at least one timed batch');
  const sorted = ms.toSorted((a, b) => a - b);
  const at = (fraction) => sorted[Math.ceil(sorted.length * fraction) - 1];
  return {
    medianMs: at(0.5),
    p90Ms: at(0.9),
    maxMs: sorted.at(-1),
    totalMs: ms.reduce((sum, time) => sum + time, 0),
    ms,
  };
}
