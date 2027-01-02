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

/** @canonical Shadow objects and calls in the Performance panel and a recorded run */
export function formatShadowDraws(
  timings: Pick<
    FrameTimings,
    | 'shadowDrawCallsPerFrame'
    | 'shadowObjectsPerFrame'
    | 'shadowRecordUploadsPerFrame'
    | 'shadowRecordBytesPerFrame'
  >
): string | null {
  const {
    shadowDrawCallsPerFrame: calls,
    shadowObjectsPerFrame: objects,
    shadowRecordUploadsPerFrame: uploads,
    shadowRecordBytesPerFrame: bytes,
  } = timings;
  if (!calls && !uploads) return null;
  const records = uploads
    ? ', ' + workCount(uploads) + (uploads === 1 ? ' upload (' : ' uploads (') + formatBytes(bytes) + ')'
    : '';
  return (
    'Shadow casters · ' +
    workCount(objects) +
    (objects === 1 ? ' object in ' : ' objects in ') +
    workCount(calls) +
    (calls === 1 ? ' draw' : ' draws') +
    records
  );
}

/** @canonical Shadow atlas writes in the Performance panel and a recorded run */
export function formatShadowPasses(
  timings: Pick<FrameTimings, 'depthOnlyShadowPassesPerFrame' | 'colourShadowPassesPerFrame'>
): string | null {
  const { depthOnlyShadowPassesPerFrame: depth, colourShadowPassesPerFrame: colour } = timings;
  if (!depth && !colour) return null;
  return `Shadow atlases · ${workCount(depth)} depth only, ${workCount(colour)} with colour`;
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

/** @canonical 3D scene updates and camera tests in the Performance panel and a recording */
export function formatSceneWork(
  timings: Pick<
    FrameTimings,
    | 'spatialSceneReadsPerFrame'
    | 'spatialBlockPacksPerFrame'
    | 'worldTransformsPerFrame'
    | 'boundsUpdatesPerFrame'
    | 'boundsTestedPerFrame'
    | 'boundsInViewPerFrame'
  >
): string | null {
  const {
    spatialSceneReadsPerFrame: reads,
    spatialBlockPacksPerFrame: packs,
    worldTransformsPerFrame: transforms,
    boundsUpdatesPerFrame: updates,
    boundsTestedPerFrame: tested,
    boundsInViewPerFrame: inside,
  } = timings;
  if (!transforms && !updates && !tested && !reads && !packs) return null;
  const shaders = reads ? `, ${workCount(reads)} shader scene reads` : '';
  const blocks = packs ? `, ${workCount(packs)} blocks packed` : '';
  return `3D · ${workCount(transforms)} transforms, ${workCount(updates)} bounds updated, ${workCount(inside)}/${workCount(tested)} in frustum${shaders}${blocks}`;
}

function workCount(value: number): string {
  return value > 0 && value < 0.05 ? '<0.05' : formatCount(value);
}
