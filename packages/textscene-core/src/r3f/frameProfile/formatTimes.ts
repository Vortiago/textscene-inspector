/** A GPU time whose result has not arrived yet. */
export const PENDING = '–';

/** @canonical a time in ms as the Performance panel and a run's issue print it */
export function formatMs(ms: number): string {
  return ms.toFixed(2);
}

/** @canonical a GPU time in ms, or the pending mark while no result has arrived */
export function formatGpuMs(ms: number | null): string {
  return ms === null ? PENDING : formatMs(ms);
}

/**
 * A per-frame count, with one decimal only where the frames differ.
 * @canonical a per-frame count as the Performance panel and a run's issue print it
 */
export function formatCount(perFrame: number): string {
  return String(Number(perFrame.toFixed(1)));
}
