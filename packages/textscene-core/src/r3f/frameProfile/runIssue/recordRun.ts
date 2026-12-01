import { recordFramesThenDraws } from '../frameProfile.js';
import type { FrameRecording } from '../frameStats.js';

/** Two seconds at 60 frames a second. */
export const RUN_FRAMES = 120;

export function recordRun(): Promise<FrameRecording[]> {
  return recordFramesThenDraws(RUN_FRAMES);
}
