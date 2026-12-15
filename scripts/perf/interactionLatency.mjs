/** Summarises how fast the page answered input before and after the view's first drawn frame. */

/** Event Timing reports no event faster than this, so it bounds an input with no entry. */
const EVENT_TIMING_THRESHOLD_MS = 16;

/** The Long Tasks API's threshold: the part of a task past it blocks input (Total Blocking Time). */
const BLOCKING_THRESHOLD_MS = 50;

/**
 * `inputs` are the `timeStamp`s of the pointerdowns sent, `events` Event Timing entries and `longTasks`
 * Long Tasks API entries, all in page milliseconds. `firstFrameMs`, when the loading screen left, splits the run.
 */
export function summariseResponsiveness({ firstFrameMs, inputs, events, longTasks }) {
  if (!Number.isFinite(firstFrameMs))
    throw new Error(`expected the time of the first drawn frame, got ${firstFrameMs}`);
  const interactions = inputLatencies(inputs, slowestPerInteraction(events));
  const isDuringLoad = ({ startTime }) => startTime < firstFrameMs;
  return {
    firstFrameMs,
    duringLoad: {
      ...latencies(interactions.filter(isDuringLoad)),
      ...blocking(longTasks.filter(isDuringLoad)),
    },
    afterLoad: {
      ...latencies(interactions.filter((entry) => !isDuringLoad(entry))),
      ...blocking(longTasks.filter((entry) => !isDuringLoad(entry))),
    },
  };
}

/** One interaction fires several events: INP counts the slowest, and the first starts it. */
function slowestPerInteraction(events) {
  const interactions = new Map();
  for (const { interactionId, startTime, duration } of events) {
    const kept = interactions.get(interactionId);
    interactions.set(interactionId, {
      startTime: Math.min(startTime, kept?.startTime ?? startTime),
      duration: Math.max(duration, kept?.duration ?? duration),
    });
  }
  return [...interactions.values()];
}

/** An interaction starts at its pointerdown, so its start time names the input that began it. */
function inputLatencies(inputs, interactions) {
  const byStart = new Map(interactions.map((entry) => [entry.startTime, entry.duration]));
  return inputs.map((startTime) => ({
    startTime,
    duration: byStart.get(startTime) ?? EVENT_TIMING_THRESHOLD_MS,
  }));
}

function latencies(interactions) {
  const durations = interactions.map(({ duration }) => duration).sort((a, b) => a - b);
  return {
    interactions: durations.length,
    p50Ms: nearestRank(durations, 0.5),
    p95Ms: nearestRank(durations, 0.95),
    maxMs: durations.at(-1) ?? null,
  };
}

/** Null for no samples, as zero would read as an instant answer. */
function nearestRank(sorted, fraction) {
  if (!sorted.length) return null;
  return sorted[Math.ceil(fraction * sorted.length) - 1];
}

function blocking(tasks) {
  return {
    longTasks: tasks.length,
    longestTaskMs: Math.max(0, ...tasks.map(({ duration }) => duration)),
    blockingMs: tasks.reduce((sum, { duration }) => sum + Math.max(0, duration - BLOCKING_THRESHOLD_MS), 0),
  };
}
