import { functionTimesOf, type FunctionTimes, type ProfilerTrace, type SourceMap } from './functionTimes.js';

/** Function times, or why the browser gave none. */
export type FunctionProfile = FunctionTimes | { unavailableReason: string };

/** Chrome samples no faster than every 10 ms on most systems, 16 ms on Windows. */
const SAMPLE_INTERVAL_MS = 10;

/** 100 s of samples, so a run at 3 frames a second still fits. */
const MAX_SAMPLES = 10_000;

interface BrowserProfiler {
  readonly sampleInterval: number;
  stop(): Promise<ProfilerTrace>;
}

type BrowserProfilerConstructor = new (options: {
  sampleInterval: number;
  maxBufferSize: number;
}) => BrowserProfiler;

/** Starts the browser's sampling profiler, and answers a function that stops it after `frames`. */
export function startFunctionSampling(): (frames: number) => Promise<FunctionProfile> {
  const Profiler = (globalThis as { Profiler?: BrowserProfilerConstructor }).Profiler;
  if (!Profiler) {
    return unavailable('this browser has no JS Self-Profiling API (Chrome and Edge have it)');
  }
  let profiler: BrowserProfiler;
  try {
    profiler = new Profiler({ sampleInterval: SAMPLE_INTERVAL_MS, maxBufferSize: MAX_SAMPLES });
  } catch (error) {
    return unavailable(`the page may not profile: ${messageOf(error)}`);
  }
  return async (frames) => {
    try {
      return await timesOfStopped(profiler, frames);
    } catch (error) {
      // The function times are an extra: their failure keeps the run's view numbers.
      return { unavailableReason: `the profile did not read: ${messageOf(error)}` };
    }
  };
}

/** Stops `profiler` and times each function it sampled over `frames`. */
async function timesOfStopped(profiler: BrowserProfiler, frames: number): Promise<FunctionTimes> {
  const trace = await profiler.stop();
  const sourceMaps = await readSourceMaps(trace.resources);
  return functionTimesOf(trace, { intervalMs: profiler.sampleInterval, frames, sourceMaps });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unavailable(unavailableReason: string): () => Promise<FunctionProfile> {
  return () => Promise.resolve({ unavailableReason });
}

/** The source map of each of the page's own scripts that has one beside it, as the web build writes them. */
async function readSourceMaps(scripts: readonly string[]): Promise<Map<string, SourceMap>> {
  const maps = new Map<string, SourceMap>();
  await Promise.all(
    scripts.filter(isOwnScript).map(async (script) => {
      const map = await readSourceMap(script);
      if (map) maps.set(script, map);
    })
  );
  return maps;
}

function isOwnScript(script: string): boolean {
  return new URL(script, globalThis.location?.href).origin === globalThis.location?.origin;
}

async function readSourceMap(script: string): Promise<SourceMap | null> {
  try {
    const response = await fetch(`${script}.map`);
    return response.ok ? sourceMapOf(await response.json()) : null;
  } catch {
    // A script without a map keeps its minified names, which the issue still places.
    return null;
  }
}

/** `json` as a source map, or null for JSON that is not one, such as a site's page for a missing file. */
function sourceMapOf(json: unknown): SourceMap | null {
  const map = json as Partial<SourceMap> | null;
  const isSourceMap =
    typeof map?.mappings === 'string' && Array.isArray(map.sources) && Array.isArray(map.names);
  return isSourceMap ? (map as SourceMap) : null;
}
