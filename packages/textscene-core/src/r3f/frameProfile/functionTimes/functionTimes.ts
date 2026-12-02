import { originalPositionOf, type SourceMap } from './sourceMap.js';

/** A trace of the JS Self-Profiling API's `Profiler.stop()`: each sample's stack of frames. */
export interface ProfilerTrace {
  resources: readonly string[];
  /** A frame without `resourceId` is the browser's own work, such as a WebGL call. */
  frames: readonly { name: string; resourceId?: number; line?: number; column?: number }[];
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
  /** The recorded frames, which ended as the profiler stopped: earlier samples are of other work. */
  frames: number;
  /** Each script's source map, by the script's URL. */
  sourceMaps: ReadonlyMap<string, SourceMap>;
}

/** Each function's own and total time per frame in `trace`, named through its script's source map. */
export function functionTimesOf(trace: ProfilerTrace, options: FunctionTimesOptions): FunctionTimes {
  const labels = trace.frames.map((frame) => labelOf(frame, trace.resources, options.sourceMaps));
  const counts = new Map<string, SampleCount>();
  const samples = samplesOfFrames(trace.samples, options.frames * options.frameMs);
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

/** The samples of the last `windowMs` before the last sample. */
function samplesOfFrames(samples: ProfilerTrace['samples'], windowMs: number): ProfilerTrace['samples'] {
  const last = samples.at(-1)?.timestamp ?? 0;
  return samples.filter((sample) => sample.timestamp >= last - windowMs);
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

interface FrameLabel {
  name: string;
  source: string;
}

function labelOf(
  frame: ProfilerTrace['frames'][number],
  resources: readonly string[],
  sourceMaps: ReadonlyMap<string, SourceMap>
): FrameLabel {
  const script = frame.resourceId === undefined ? undefined : resources[frame.resourceId];
  if (script === undefined || frame.line === undefined || frame.column === undefined) {
    return { name: nameOrAnonymous(frame.name), source: 'browser' };
  }
  const map = sourceMaps.get(script);
  // The profiler counts lines and columns from 1, a source map from 0.
  const original = map && originalPositionOf(map, frame.line - 1, frame.column - 1);
  if (!original) {
    return {
      name: nameOrAnonymous(frame.name),
      source: `${fileNameOf(script)}:${frame.line}:${frame.column}`,
    };
  }
  // An anonymous function's start maps to whatever name comes first in it, such as a parameter's.
  return {
    name: frame.name ? (original.name ?? frame.name) : nameOrAnonymous(frame.name),
    source: `${repoPathOf(original.source)}:${original.line + 1}`,
  };
}

function nameOrAnonymous(name: string): string {
  return name || '(anonymous)';
}

function fileNameOf(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1);
}

/** A source path as a package path: a dependency's after its store's folders, a workspace's as named. */
function repoPathOf(source: string): string {
  const dependency = source.lastIndexOf('node_modules/');
  if (dependency >= 0) return source.slice(dependency + 'node_modules/'.length);
  return /^(?:\.\.\/)*(?:packages\/textscene-|apps\/textscene-)?(.*)$/.exec(source)![1]!;
}
