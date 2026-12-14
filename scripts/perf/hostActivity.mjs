import { readFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';

// Linux reports the cumulative time with at least one task waiting for CPU time, in microseconds.
function pressureUs() {
  if (process.platform !== 'linux') return;
  try {
    const data = readFileSync('/proc/pressure/cpu', 'utf8');
    const match = /^some [^\n]*\btotal=(\d+)/m.exec(data);
    if (match) return Number(match[1]);
  } catch {
    // The counters can be absent or unavailable inside a container.
  }
}

/** Read the machine outside the recorded loop. The browser and its GPU process run separately from Node. */
export function hostCounters() {
  const processors = cpus();
  let idle = 0;
  let busy = 0;
  for (const { times } of processors) {
    idle += times.idle;
    busy += times.user + times.nice + times.sys + times.irq;
  }
  return {
    processors: processors.length,
    available: availableParallelism(),
    idle,
    busy,
    pressureUs: pressureUs(),
    at: performance.now(),
  };
}

export function hostActivity(before, after) {
  const { processors, available } = before;
  const wallMs = after.at - before.at;
  const idle = after.idle - before.idle;
  const busy = after.busy - before.busy;
  if (
    !processors ||
    processors !== after.processors ||
    available !== after.available ||
    wallMs <= 0 ||
    idle < 0 ||
    busy < 0 ||
    idle + busy <= 0
  )
    return;
  const activity = { processors, available, wallMs, busyPercent: (100 * busy) / (idle + busy) };
  const waitingUs = after.pressureUs - before.pressureUs;
  if (waitingUs >= 0 && waitingUs <= 1000 * wallMs) activity.pressurePercent = waitingUs / (10 * wallMs);
  return activity;
}
