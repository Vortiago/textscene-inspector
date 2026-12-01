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

export async function recordRun(): Promise<Run> {
  const { views, overFrames } = await recordFramesThenDraws(RUN_FRAMES, () => {
    const stop = startFunctionSampling();
    return () => stop(RUN_FRAMES);
  });
  return { views, functions: await overFrames };
}
