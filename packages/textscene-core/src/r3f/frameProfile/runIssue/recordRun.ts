import { recordFramesThenDraws } from '../frameProfile.js';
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
  const { views, overFrames } = await recordFramesThenDraws(RUN_FRAMES, () => {
    const sampling = startFunctionSampling();
    // Function times are per frame of the first view, whose frame interval the samples share.
    return { end: (recorded) => sampling.end(recorded[0]!.frameMs), cancel: () => sampling.cancel() };
  });
  return { views, functions: overFrames };
}
