import { perObject } from '../../../utils/perObject.js';

/** A trace of the JS Self-Profiling API's `Profiler.stop()`: each sample's stack of frames. */
export interface ProfilerTrace {
  resources: readonly string[];
  /** A frame without `resourceId` is the browser's own work, such as a WebGL call. */
  frames: readonly { name: string; resourceId?: number; line?: number; column?: number }[];
  stacks: readonly { frameId: number; parentId?: number }[];
  /** A sample without `stackId` ran no script. */
  samples: readonly { timestamp: number; stackId?: number }[];
}

/** The fields of a version 3 source map that name a generated position. */
export interface SourceMap {
  sources: readonly string[];
  names: readonly string[];
  mappings: string;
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
  /** The frames the samples ran over, which each time is divided by. */
  frames: number;
  /** Each script's source map, by the script's URL. */
  sourceMaps: ReadonlyMap<string, SourceMap>;
}

/** Each function's own and total time per frame in `trace`, named through its script's source map. */
export function functionTimesOf(trace: ProfilerTrace, options: FunctionTimesOptions): FunctionTimes {
  const labels = trace.frames.map((frame) => labelOf(frame, trace.resources, options.sourceMaps));
  const counts = new Map<string, SampleCount>();
  let idleSamples = 0;
  for (const { stackId } of trace.samples) {
    if (stackId === undefined) idleSamples += 1;
    else countStack(trace.stacks, stackId, labels, counts);
  }
  const msPerSample = options.intervalMs / options.frames;
  const functions = [...counts.values()]
    .map(({ label, self, total }) => ({ ...label, selfMs: self * msPerSample, totalMs: total * msPerSample }))
    .sort((a, b) => b.selfMs - a.selfMs || b.totalMs - a.totalMs);
  return { intervalMs: options.intervalMs, samples: trace.samples.length, idleSamples, functions };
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
  return {
    name: nameOrAnonymous(original.name ?? frame.name),
    source: `${repoPathOf(original.source)}:${original.line + 1}`,
  };
}

function nameOrAnonymous(name: string): string {
  return name || '(anonymous)';
}

interface OriginalPosition {
  source: string;
  line: number;
  name: string | null;
}

/** Each generated line's mappings in column order, decoded once for every frame a map names. */
const decodedMappings = perObject(decodeMappings);

/** The source of the last mapping at or before `column` of `line`, null for none or an unmapped segment. */
function originalPositionOf(map: SourceMap, line: number, column: number): OriginalPosition | null {
  const segments = decodedMappings(map)[line] ?? [];
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (segments[middle]!.column <= column) low = middle + 1;
    else high = middle;
  }
  return low > 0 ? segments[low - 1]!.original : null;
}

/** A generated column, and the source position it maps to, or null for a segment that maps nothing. */
interface Segment {
  column: number;
  original: OriginalPosition | null;
}

/** A map's mappings as absolute positions: each field but the generated column carries across lines. */
function decodeMappings(map: SourceMap): Segment[][] {
  const state = { source: 0, line: 0, sourceColumn: 0, name: 0 };
  return map.mappings.split(';').map((generatedLine) => {
    let column = 0;
    const segments: Segment[] = [];
    for (const segment of generatedLine.split(',')) {
      if (segment === '') continue;
      const fields = decodeVlq(segment);
      column += fields[0]!;
      if (fields.length < 4) {
        segments.push({ column, original: null });
        continue;
      }
      state.source += fields[1]!;
      state.line += fields[2]!;
      state.sourceColumn += fields[3]!;
      const hasName = fields.length >= 5;
      if (hasName) state.name += fields[4]!;
      const name = hasName ? (map.names[state.name] ?? null) : null;
      const original = { source: map.sources[state.source] ?? '', line: state.line, name };
      segments.push({ column, original });
    }
    return segments;
  });
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const VLQ_CONTINUES = 32;

/** The signed numbers of one source map segment, in base-64 variable-length quantities. */
function decodeVlq(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = BASE64.indexOf(char);
    value += (digit & (VLQ_CONTINUES - 1)) << shift;
    if (digit & VLQ_CONTINUES) {
      shift += 5;
      continue;
    }
    // The lowest bit is the sign.
    values.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0;
    shift = 0;
  }
  return values;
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
