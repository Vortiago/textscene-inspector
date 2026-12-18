import {
  functionTimesOf,
  type FunctionTimes,
  type FunctionTimesOptions,
  type ProfilerTrace,
} from './functionTimes.js';
import { readSourceMaps } from './profileSources.js';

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

/** The recorded frames the samples are of: their count, mean interval and end. */
export type RecordedFrames = Pick<FunctionTimesOptions, 'frameMs' | 'frames' | 'lastFrameAt'>;

/** A running sample of each function: `end` times them per recorded frame, `cancel` drops them. */
export interface FunctionSampling {
  end(recorded: RecordedFrames): Promise<FunctionProfile>;
  cancel(): void;
}

/** Starts the browser's sampling profiler. */
export function startFunctionSampling(): FunctionSampling {
  const Profiler = (globalThis as { Profiler?: BrowserProfilerConstructor }).Profiler;
  if (!Profiler) return unavailable(noProfilerReason());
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

function noProfilerReason(): string {
  if (globalThis.document === undefined)
    return 'a render worker draws the view, and Chrome gives a worker no JS Self-Profiling API';
  return 'this browser has no JS Self-Profiling API (Chrome and Edge have it)';
}

function unavailable(unavailableReason: string): FunctionSampling {
  return { end: () => Promise.resolve({ unavailableReason }), cancel: () => {} };
}
