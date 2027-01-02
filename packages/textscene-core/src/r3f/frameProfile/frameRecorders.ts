import type { FrameRecording } from './frameStats.js';
import type { RecordedDevice } from './recordedDevice.js';
import type { RecordOptions } from './frameRecording.js';
import type { Run } from './runIssue/recordRun.js';
import type { EffectStage, StageSelection } from '../../shaders/effects/effectStages.js';
import { pinShaderTime } from '../shaderTime/canvasShaderTime.js';

/** A thread that draws views of its own, such as a render worker: it records them there. */
export interface FrameRecorder {
  devices(): Promise<RecordedDevice[]>;
  /** None where no view of the thread has Performance on. */
  recordFrames(options: RecordOptions): Promise<FrameRecording[]>;
  recordRun(): Promise<Run | null>;
  /** Starts a read of each effect stage the thread draws. The answer ends it. */
  readEffectStages(selection?: StageSelection): Promise<() => Promise<EffectStage[]>>;
  /** Holds the `TIME` of each view the thread draws at `seconds`; null frees it. */
  pinShaderTime(seconds: number | null): Promise<void>;
}

/** Written only by `addFrameRecorder` and the removal it returns. */
const recorders = new Set<FrameRecorder>();

export function addFrameRecorder(recorder: FrameRecorder): () => void {
  recorders.add(recorder);
  return () => recorders.delete(recorder);
}

/**
 * @canonical The frame recorders this thread runs
 */
export function frameRecorders(): readonly FrameRecorder[] {
  return [...recorders];
}

/** `readEffectStages` over this thread's views and every recorder's, which a render worker draws. */
export async function readViewEffectStages(
  selection?: StageSelection
): Promise<() => Promise<EffectStage[]>> {
  const { readEffectStages } = await import('../../shaders/effects/effectStages.js');
  const remote = await Promise.all(frameRecorders().map((recorder) => recorder.readEffectStages(selection)));
  const local = readEffectStages(selection);
  return async () => [...local(), ...(await Promise.all(remote.map((end) => end()))).flat()];
}

/** `pinShaderTime` over this thread's views and every recorder's, so a capture draws one `TIME`. */
export async function pinViewShaderTime(seconds: number | null): Promise<void> {
  pinShaderTime(seconds);
  await Promise.all(frameRecorders().map((recorder) => recorder.pinShaderTime(seconds)));
}
