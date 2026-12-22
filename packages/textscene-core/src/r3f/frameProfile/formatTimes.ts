import type { FrameTimings } from './frameStats.js';

/** A time whose measure has not arrived yet. */
export const PENDING = '–';

/** @canonical a time in ms as the Performance panel and a run's issue print it */
export function formatMs(ms: number): string {
  return ms.toFixed(2);
}

/** @canonical a time in ms, or the pending mark while no result has arrived */
export function formatPendingMs(ms: number | null): string {
  return ms === null ? PENDING : formatMs(ms);
}

/**
 * A per-frame count, with one decimal only where the frames differ.
 * @canonical a per-frame count as the Performance panel and a run's issue print it
 */
export function formatCount(perFrame: number): string {
  return String(Number(perFrame.toFixed(1)));
}

/** @canonical the share of the frame interval spent on GPU commands in the panel and run report */
export function formatGpuShare(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** @canonical a byte count as the Performance panel and a run's issue print it */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'unknown';
  if (bytes < 1024) return `${formatCount(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** @canonical Positional shadows in the Performance panel and a recorded run */
export function formatPositionalShadows(
  timings: Pick<
    FrameTimings,
    'positionalShadowUpdatesPerFrame' | 'positionalShadowReusesPerFrame' | 'tightShadowUpdatesPerFrame'
  >
): string | null {
  const {
    positionalShadowUpdatesPerFrame: updates,
    positionalShadowReusesPerFrame: reused,
    tightShadowUpdatesPerFrame: tight,
  } = timings;
  if (!updates && !reused) return null;
  const detail = tight ? ' (' + formatCount(tight) + ' tightly culled)' : '';
  return (
    'Positional shadows · ' +
    formatCount(updates) +
    ' updated' +
    detail +
    ', ' +
    formatCount(reused) +
    ' reused'
  );
}
