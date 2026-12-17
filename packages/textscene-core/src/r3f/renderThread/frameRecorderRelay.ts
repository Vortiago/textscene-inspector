import { hasTimedViews, recordFrames } from '../frameProfile/frameProfile.js';
import { recordRun } from '../frameProfile/runIssue/recordRun.js';
import { addFrameRecorder } from '../frameProfile/frameRecorders.js';
import type { RecordOptions } from '../frameProfile/frameRecording.js';
import type { EffectStage } from '../../shaders/effects/effectStages.js';
import type { FrameRecording } from '../frameProfile/frameStats.js';
import type { Run } from '../frameProfile/runIssue/recordRun.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';

export interface FrameRecorderProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    events: Record<never, never>;
    serves: {
      recordFrames(options: RecordOptions): FrameRecording[] | Promise<FrameRecording[]>;
      recordRun(): Promise<Run> | null;
      readEffectStages(): Promise<void>;
      endEffectStages(): EffectStage[];
    };
  };
}

/** The worker records its own views when the page asks, as the page's console and Record run do. */
export function serveFrameRecording(channel: WorkerChannel<FrameRecorderProtocol>): void {
  let endStages: (() => EffectStage[]) | null = null;
  // A worker with no view timed answers none, so the page still records the views that are.
  channel.serve('recordFrames', (options: RecordOptions) => (hasTimedViews() ? recordFrames(options) : []));
  channel.serve('recordRun', () => (hasTimedViews() ? recordRun() : null));
  channel.serve('readEffectStages', async () => {
    const { readEffectStages } = await import('../../shaders/effects/effectStages.js');
    endStages?.();
    endStages = readEffectStages();
  });
  channel.serve(
    'endEffectStages',
    () => {
      if (!endStages) throw new Error('expected a read of effect stages to end, got none started');
      const stages = endStages();
      endStages = null;
      return stages;
    },
    (stages) => (stages as EffectStage[]).map((stage) => stage.texels.buffer as ArrayBuffer)
  );
}

/** The page's recordings take in the worker's views. Returns the removal. */
export function recordWorkerFrames(channel: PageChannel<FrameRecorderProtocol>): () => void {
  return addFrameRecorder({
    recordFrames: (options) => channel.request('recordFrames', [options]),
    recordRun: () => channel.request('recordRun', []),
    readEffectStages: async () => {
      await channel.request('readEffectStages', []);
      return () => channel.request('endEffectStages', []);
    },
  });
}
