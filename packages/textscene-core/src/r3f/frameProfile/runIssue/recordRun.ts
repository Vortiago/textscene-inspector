import { recordFrames } from '../frameProfile.js';
import type { FrameRecording } from '../frameStats.js';

/** Two seconds at 60 frames a second. */
export const RUN_FRAMES = 120;

/**
 * A recording of each view with Performance on, with the draws of a second recording after it.
 * A query per draw slows the frames it times, so the first recording times none.
 */
export async function recordRun(): Promise<FrameRecording[]> {
  const views = await recordFrames({ frames: RUN_FRAMES });
  const drawn = await recordFrames({ frames: RUN_FRAMES, draws: true });
  return views.map((view, index) => ({ ...view, draws: drawn[index]?.draws }));
}
