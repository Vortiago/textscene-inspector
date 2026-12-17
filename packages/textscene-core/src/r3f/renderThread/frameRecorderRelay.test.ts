import { afterEach, describe, expect, it, vi } from 'vitest';
import { channelPair } from './portChannel.testkit';
import type { FrameRecorderProtocol } from './frameRecorderRelay';
import { recordWorkerFrames, serveFrameRecording } from './frameRecorderRelay';
import * as frameProfile from '../frameProfile/frameProfile';
import { frameRecorders } from '../frameProfile/frameRecorders';
import type { FrameRecording } from '../frameProfile/frameStats';
import { pinShaderTime } from '../shaderTime/canvasShaderTime';

afterEach(() => vi.restoreAllMocks());
afterEach(() => pinShaderTime(null));

describe('the worker’s frame recording', () => {
  it('records the worker’s views when the page records frames', async () => {
    const recorded = [{ frames: 2 }] as unknown as FrameRecording[];
    vi.spyOn(frameProfile, 'hasTimedViews').mockReturnValue(true);
    const record = vi.spyOn(frameProfile, 'recordFrames').mockResolvedValue(recorded);
    const { page, worker } = channelPair<FrameRecorderProtocol>();
    serveFrameRecording(worker);
    const stop = recordWorkerFrames(page);

    const views = await frameRecorders()[0]!.recordFrames({ frames: 2 });

    expect(views).toEqual(recorded);
    expect(record).toHaveBeenCalledWith({ frames: 2 });
    stop();
  });

  it('answers no recording for a worker with no view that has Performance on', async () => {
    vi.spyOn(frameProfile, 'hasTimedViews').mockReturnValue(false);
    const { page, worker } = channelPair<FrameRecorderProtocol>();
    serveFrameRecording(worker);
    const stop = recordWorkerFrames(page);

    const [recorder] = frameRecorders();
    expect([await recorder!.recordFrames({ frames: 2 }), await recorder!.recordRun()]).toEqual([[], null]);
    stop();
  });

  it('leaves the page’s recordings once the view’s worker ends', () => {
    const { page } = channelPair<FrameRecorderProtocol>();
    const stop = recordWorkerFrames(page);

    stop();

    expect(frameRecorders()).toEqual([]);
  });

  it('pins a worker that starts after a pin to the page’s pinned TIME', async () => {
    pinShaderTime(0.75);
    const { page, worker } = channelPair<FrameRecorderProtocol>();
    const pinned = new Promise((resolve) => worker.serve('pinShaderTime', resolve));
    const stop = recordWorkerFrames(page);

    expect(await pinned).toBe(0.75);
    stop();
  });

  it('refuses to end a read of effect stages it never started', async () => {
    const { page, worker } = channelPair<FrameRecorderProtocol>();
    serveFrameRecording(worker);

    await expect(page.request('endEffectStages', [])).rejects.toThrow(
      'expected a read of effect stages to end, got none started'
    );
  });
});
