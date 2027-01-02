import { hasTimedViews, localViewDevices, recordFrames } from '../frameProfile/frameProfile.js';
import { recordRun } from '../frameProfile/runIssue/recordRun.js';
import { addFrameRecorder } from '../frameProfile/frameRecorders.js';
import type { RecordOptions } from '../frameProfile/frameRecording.js';
import type { EffectStage, StageSelection } from '../../shaders/effects/effectStages.js';
import type { FrameRecording } from '../frameProfile/frameStats.js';
import type { RecordedDevice } from '../frameProfile/recordedDevice.js';
import type { Run } from '../frameProfile/runIssue/recordRun.js';
import type { PageChannel, WorkerChannel } from './portChannel.js';
import { pinnedShaderTime, pinShaderTime } from '../shaderTime/canvasShaderTime.js';
import { pageEnvironment } from '../../utils/pageEnvironment.js';

export interface FrameRecorderProtocol {
  page: { events: Record<never, never>; serves: Record<never, never> };
  worker: {
    events: Record<never, never>;
    serves: {
      devices(): RecordedDevice[];
      recordFrames(options: RecordOptions): FrameRecording[] | Promise<FrameRecording[]>;
      recordRun(): Promise<Run> | null;
      readEffectStages(selection?: StageSelection): Promise<void>;
      endEffectStages(): EffectStage[];
      pinShaderTime(seconds: number | null): void;
    };
  };
}

/** The worker records its own views when the page asks, as the page's console and Record run do. */
export function serveFrameRecording(channel: WorkerChannel<FrameRecorderProtocol>): void {
  let endStages: (() => EffectStage[]) | null = null;
  channel.serve('devices', localViewDevices);
  // A worker with no view timed answers none, so the page still records the views that are.
  channel.serve('recordFrames', (options: RecordOptions) => (hasTimedViews() ? recordFrames(options) : []));
  channel.serve('recordRun', () => (hasTimedViews() ? recordRun() : null));
  channel.serve('readEffectStages', async (selection) => {
    const { readEffectStages } = await import('../../shaders/effects/effectStages.js');
    endStages?.();
    endStages = readEffectStages(selection);
  });
  channel.serve('pinShaderTime', pinShaderTime);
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
  followPagePin(channel);
  return addFrameRecorder({
    devices: () => withPageUrl(channel.request('devices', [])),
    recordFrames: (options) => withPageUrl(channel.request('recordFrames', [options])),
    recordRun: () => withPageUrl(channel.request('recordRun', [])),
    readEffectStages: async (selection) => {
      await channel.request('readEffectStages', [selection]);
      return () => channel.request('endEffectStages', []);
    },
    pinShaderTime: (seconds) => channel.request('pinShaderTime', [seconds]),
  });
}

// The worker knows only the page URL at startup. A scene switch can also happen while we wait.
async function withPageUrl<T extends RecordedDevice[] | FrameRecording[] | Run | null>(
  pending: Promise<T>
): Promise<T> {
  const { url } = pageEnvironment();
  const result = await pending;
  if (!result) return result;
  for (const entry of Array.isArray(result) ? result : result.views) {
    const device = 'device' in entry ? entry.device : entry;
    device.url = url;
  }
  return result;
}

/** A worker started after a pin holds its views at the page's pinned `TIME` too. */
function followPagePin(channel: PageChannel<FrameRecorderProtocol>): void {
  const pinned = pinnedShaderTime();
  if (pinned === null) return;
  // A worker that closes before it answers draws no view, so it has no `TIME` to pin.
  channel.request('pinShaderTime', [pinned]).catch(() => {});
}
