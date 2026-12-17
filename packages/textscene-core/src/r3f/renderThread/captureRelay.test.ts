import { describe, expect, it } from 'vitest';
import { channelPair } from './portChannel.testkit';
import type { CaptureProtocol } from './captureRelay';
import { serveCapture } from './captureRelay';

describe('serveCapture', () => {
  it('answers two captures that share one image with the whole image each', async () => {
    const { page, worker } = channelPair<CaptureProtocol>();
    const shared = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 4]) };
    serveCapture(worker, async () => shared);
    const answers = await Promise.all([page.request('capture', []), page.request('capture', [])]);
    expect(answers.map((image) => [...(image as typeof shared).data])).toEqual([
      [1, 2, 3, 4],
      [1, 2, 3, 4],
    ]);
  });
});
