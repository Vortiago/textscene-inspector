import { profileFrameLabel, type FrameLabel, type ProfileFrame } from './profileSources.js';
import type { SourceMap } from './sourceMap.js';

/** A trace of the JS Self-Profiling API's `Profiler.stop()`: each sample's stack of frames. */
export interface ProfilerTrace {
  resources: readonly string[];
  /** A frame without `resourceId` is the browser's own work, such as a WebGL call. */
  frames: readonly ProfileFrame[];
  stacks: readonly { frameId: number; parentId?: number }[];
  /** A sample without `stackId` ran no script. */
  samples: readonly { timestamp: number; stackId?: number }[];
}

export interface FunctionTime {
  name: string;
  /** `file:line` in the source, else `script:line:column` in the minified script, else `browser`. */
  source: string;
  /** The time per frame of the samples the function ran in. */
  selfMs: number;
  /** The time per frame of the samples the function was on the stack in, its callees' time with its own. */
  totalMs: number;
}

export interface FunctionTimes {
  intervalMs: number;
  samples: number;
  idleSamples: number;
  /** Longest own time first. */
  functions: FunctionTime[];
}

export interface FunctionTimesOptions {
  intervalMs: number;
  /** The mean frame interval of the samples: a function's share of them times this is its time per frame. */
  frameMs: number;
  /** The recorded frames, which ended at `lastFrameAt`: earlier samples are of other work. */
  frames: number;
  /** The `performance.now()` of the last recorded frame: later samples are of the wait for the run to end. */
  lastFrameAt: number;
  /** Each script's source map, by the script's URL. */
  sourceMaps: ReadonlyMap<string, SourceMap>;
}

/** Each function's own and total time per frame in `trace`, named through its script's source map. */
export function functionTimesOf(trace: ProfilerTrace, options: FunctionTimesOptions): FunctionTimes {
  const labels = trace.frames.map((frame) => profileFrameLabel(frame, trace.resources, options.sourceMaps));
  const counts = new Map<string, SampleCount>();
  const samples = samplesOfFrames(trace.samples, options.lastFrameAt, options.frames * options.frameMs);
  let idleSamples = 0;
  for (const { stackId } of samples) {
    if (stackId === undefined) idleSamples += 1;
    else countStack(trace.stacks, stackId, labels, counts);
  }
  const msPerSample = samples.length > 0 ? options.frameMs / samples.length : 0;
  const functions = [...counts.values()]
    .map(({ label, self, total }) => ({ ...label, selfMs: self * msPerSample, totalMs: total * msPerSample }))
    .sort((a, b) => b.selfMs - a.selfMs || b.totalMs - a.totalMs);
  return { intervalMs: options.intervalMs, samples: samples.length, idleSamples, functions };
}

/** The samples of the `windowMs` that end at `endMs`. */
function samplesOfFrames(
  samples: ProfilerTrace['samples'],
  endMs: number,
  windowMs: number
): ProfilerTrace['samples'] {
  return samples.filter(({ timestamp }) => timestamp >= endMs - windowMs && timestamp <= endMs);
}

/** The samples a function ran in, and those it was on the stack in. */
interface SampleCount {
  label: FrameLabel;
  self: number;
  total: number;
}

/** Adds one sample of the stack `top` to each function on it, keyed by label so merged ones share it. */
function countStack(
  stacks: ProfilerTrace['stacks'],
  top: number,
  labels: readonly FrameLabel[],
  counts: Map<string, SampleCount>
): void {
  // A recursive function is on the stack more than once, but its sample counts once.
  const counted = new Set<SampleCount>();
  for (let id: number | undefined = top; id !== undefined; id = stacks[id]!.parentId) {
    const label = labels[stacks[id]!.frameId]!;
    const key = `${label.name}\n${label.source}`;
    let count = counts.get(key);
    if (!count) counts.set(key, (count = { label, self: 0, total: 0 }));
    if (id === top) count.self += 1;
    if (!counted.has(count)) count.total += 1;
    counted.add(count);
  }
}
