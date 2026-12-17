import { hasTimedViews, noTimedView, recordFramesThenDraws } from '../frameProfile.js';
import { frameRecorders } from '../frameRecorders.js';
import type { FrameRecording } from '../frameStats.js';
import { startFunctionSampling, type FunctionProfile } from '../functionTimes/sampleFunctions.js';

/** Two seconds at 60 frames a second. */
const RUN_FRAMES = 120;

/** What a run records: each timed view, and the time of each function the page ran meanwhile. */
export interface Run {
  views: FrameRecording[];
  functions: FunctionProfile;
}

/** Written only by `recordRun`: the run in progress, which a second press joins. Cleared when it settles. */
let running: Promise<Run> | null = null;

/** Records a run, or joins the one in progress: two at once would time each other's draw queries. */
export function recordRun(): Promise<Run> {
  running ??= recordNewRun().finally(() => (running = null));
  return running;
}

async function recordNewRun(): Promise<Run> {
  const remote = frameRecorders().map((recorder) => recorder.recordRun());
  if (remote.length === 0) return recordThisThread();
  const local = hasTimedViews() ? [recordThisThread()] : [];
  const runs = (await Promise.all([...local, ...remote])).filter((run) => run !== null);
  if (runs.length === 0) throw noTimedView();
  // A run's function times are one thread's: the first run's thread draws the first view.
  return { views: runs.flatMap((run) => run.views), functions: runs[0]!.functions };
}

async function recordThisThread(): Promise<Run> {
  const { views, overFrames } = await recordFramesThenDraws(RUN_FRAMES, () => {
    const sampling = startFunctionSampling();
    // Function times are per frame of the first view, whose frame interval the samples share.
    return { end: (recorded) => sampling.end(recorded[0]!), cancel: () => sampling.cancel() };
  });
  return { views, functions: overFrames };
}
