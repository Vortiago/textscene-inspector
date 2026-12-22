import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { describe, expect, it } from 'vitest';
import { channelPair } from '../renderThread/portChannel.testkit';
import {
  recordWorkerFrames,
  serveFrameRecording,
  type FrameRecorderProtocol,
} from '../renderThread/frameRecorderRelay';
import { hasTimedViews, startFrameCount } from './frameProfile';
import { cpuOnlyRenderer } from './frameProfile.testkit';
import { readViewDevices } from './viewRecording';

describe('reading devices without enabling Performance', () => {
  it('takes a detached snapshot of the live drawing buffer and quality', async () => {
    const renderer = cpuOnlyRenderer();
    const profile = startFrameCount(renderer, () => {});
    try {
      renderer.domElement.width = 320;
      profile.setQuality({ ...DEFAULT_QUALITY });
      const [device] = await readViewDevices();
      expect(device?.canvas.width).toBe(320);
      device!.quality!.shadows = false;
      renderer.domElement.width = 640;
      expect(await readViewDevices()).toMatchObject([{ canvas: { width: 640 }, quality: { shadows: true } }]);
      expect(device?.canvas.width).toBe(320);
      expect(hasTimedViews()).toBe(false);
    } finally {
      profile.stop();
    }
    expect(await readViewDevices()).toEqual([]);
  });

  it('reports both local drawings even with Performance off', async () => {
    const first = cpuOnlyRenderer();
    const second = cpuOnlyRenderer();
    first.domElement.width = 160;
    second.domElement.width = 320;
    const a = startFrameCount(first, () => {});
    const b = startFrameCount(second, () => {});
    try {
      const devices = await readViewDevices();
      expect(devices.map(({ canvas }) => canvas.width).sort((x, y) => x - y)).toEqual([160, 320]);
      expect(hasTimedViews()).toBe(false);
    } finally {
      a.stop();
      b.stop();
    }
  });

  it('reports an unmounted worker as empty and rejects a lost connection', async () => {
    const { page, worker } = channelPair<FrameRecorderProtocol>();
    serveFrameRecording(worker);
    const stop = recordWorkerFrames(page);
    try {
      expect(await readViewDevices()).toEqual([]);
      page.close();
      await expect(readViewDevices()).rejects.toThrow(/closed/);
    } finally {
      stop();
    }
  });
});
