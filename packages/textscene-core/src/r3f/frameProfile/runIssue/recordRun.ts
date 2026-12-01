import { recordFrames } from '../frameProfile.js';
import type { FrameRecording } from '../frameStats.js';

/** Two seconds at 60 frames a second. */
export const RUN_FRAMES = 120;

/** Each timed view's frames, then its draws from a second recording: a query per draw slows its frame. */
export async function recordRun(): Promise<FrameRecording[]> {
  const views = await recordFrames({ frames: RUN_FRAMES });
  const drawn = await recordFrames({ frames: RUN_FRAMES, draws: true });
  if (drawn.length !== views.length) {
    throw new Error(`expected the ${views.length} recorded views to time their draws, got ${drawn.length}`);
  }
  return views.map((view, index) => ({ ...view, draws: drawn[index]!.draws }));
}
