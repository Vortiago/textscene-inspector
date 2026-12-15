import type { JobRecord } from '../../workers/jobTrace.js';

/** @canonical the totals of a procedural job trace or a subset requested during one edit */
export function summarizeJobs(jobs: readonly JobRecord[]) {
  const spans: { at: number; delta: number }[] = [];
  let cancelled = 0,
    failed = 0,
    pending = 0,
    stale = 0,
    discarded = 0;
  let discardedMs: number | null = null;
  let discardedUnmeasured = 0,
    discardedInFlightMs = 0;
  let executionMs = 0,
    measured = 0,
    peak = 0,
    attempts = 0,
    uploads = 0,
    uploadBytes = 0;
  for (const job of jobs) {
    if (job.outcome === 'cancelled') cancelled++;
    if (job.outcome === 'failed') failed++;
    if (job.outcome === 'pending') pending++;
    const dropped = job.deliveries.length > 0 && job.deliveries.every((use) => use.staleMs !== null);
    const wasted = job.outcome === 'cancelled' || (job.outcome === 'success' && dropped);
    if (wasted) discarded++;
    stale += job.staleReplies;
    for (const use of job.deliveries) {
      if (use.staleMs !== null && job.outcome === 'success') stale++;
      uploads += use.uploads;
      uploadBytes += use.uploadBytes;
    }
    for (const attempt of job.attempts) {
      attempts++;
      const { executionStartMs: start, executionMs: ms } = attempt;
      if (wasted && attempt.endMs !== null) {
        discardedInFlightMs += attempt.endMs - attempt.startMs;
        if (ms === null) discardedUnmeasured++;
        else discardedMs = (discardedMs ?? 0) + ms;
      }
      if (ms === null || start === null) continue;
      measured++;
      executionMs += ms;
      peak = Math.max(peak, 1);
      if (ms > 0) spans.push({ at: start, delta: 1 }, { at: start + ms, delta: -1 });
    }
  }
  let active = 0,
    overlapMs = 0,
    previous = 0;
  for (const point of spans.sort((a, b) => a.at - b.at || a.delta - b.delta)) {
    if (active > 1) overlapMs += point.at - previous;
    previous = point.at;
    active += point.delta;
    peak = Math.max(peak, active);
  }
  return {
    jobs: jobs.length,
    attempts,
    pending,
    cancelled,
    failed,
    stale,
    discarded,
    measured,
    peak: measured ? peak : null,
    overlapMs: measured ? overlapMs : null,
    executionMs: measured ? executionMs : null,
    discardedMs,
    discardedUnmeasured,
    discardedInFlightMs,
    uploads,
    uploadBytes,
  };
}
