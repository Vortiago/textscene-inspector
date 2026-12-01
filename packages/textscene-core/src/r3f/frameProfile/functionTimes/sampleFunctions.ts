import {
  functionTimesOf,
  type FunctionTimes,
  type FunctionTimesOptions,
  type ProfilerTrace,
} from './functionTimes.js';
import type { SourceMap } from './sourceMap.js';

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

/** A running sample of each function: `end` times them per recorded frame, `cancel` drops them. */
/** The recorded frames the samples are of: their count and mean interval. */
export type RecordedFrames = Pick<FunctionTimesOptions, 'frameMs' | 'frames'>;

export interface FunctionSampling {
  end(recorded: RecordedFrames): Promise<FunctionProfile>;
  cancel(): void;
}

/** Starts the browser's sampling profiler. */
export function startFunctionSampling(): FunctionSampling {
  const Profiler = (globalThis as { Profiler?: BrowserProfilerConstructor }).Profiler;
  if (!Profiler) return unavailable('this browser has no JS Self-Profiling API (Chrome and Edge have it)');
  let profiler: BrowserProfiler;
  try {
    profiler = new Profiler({ sampleInterval: SAMPLE_INTERVAL_MS, maxBufferSize: MAX_SAMPLES });
  } catch (error) {
    return unavailable(`the page may not profile: ${messageOf(error)}`);
  }
  return {
    end: async (recorded) => {
      try {
        return await timesOfStopped(profiler, recorded);
      } catch (error) {
        // The function times are an extra: their failure keeps the run's view numbers.
        return { unavailableReason: `the profile did not read: ${messageOf(error)}` };
      }
    },
    cancel: () => {
      // A failed run reads no trace, so its stop only frees the profiler.
      profiler.stop().catch(() => {});
    },
  };
}

/** Stops `profiler` and times each function it sampled per recorded frame. */
async function timesOfStopped(profiler: BrowserProfiler, recorded: RecordedFrames): Promise<FunctionTimes> {
  const trace = await profiler.stop();
  const sourceMaps = await readSourceMaps(trace.resources);
  return functionTimesOf(trace, { intervalMs: profiler.sampleInterval, ...recorded, sourceMaps });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function unavailable(unavailableReason: string): FunctionSampling {
  return { end: () => Promise.resolve({ unavailableReason }), cancel: () => {} };
}

/** The source map beside each of the page's own scripts, as the web build writes them. */
async function readSourceMaps(scripts: readonly string[]): Promise<Map<string, SourceMap>> {
  const maps = new Map<string, SourceMap>();
  await Promise.all(
    scripts.map(async (script) => {
      const mapUrl = mapUrlOf(script);
      const map = mapUrl && (await readSourceMap(mapUrl));
      if (map) maps.set(script, map);
    })
  );
  return maps;
}

/** The map beside a built script of the page's own site, or null for a page, a module or another site. */
function mapUrlOf(script: string): string | null {
  const url = new URL(script, globalThis.location?.href);
  const isOwnBuiltScript = url.origin === globalThis.location?.origin && url.pathname.endsWith('.js');
  return isOwnBuiltScript ? `${url.origin}${url.pathname}.map` : null;
}

async function readSourceMap(mapUrl: string): Promise<SourceMap | null> {
  try {
    const response = await fetch(mapUrl);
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
