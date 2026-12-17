import { describe, expect, it } from 'vitest';
import type { GpuFence } from '../tiledUpload/gpuPacer.js';
import { shownFence } from './shownFence.js';

function gpuFence() {
  let isDone = false;
  let disposed = 0;
  const fence: GpuFence = { isDone: () => isDone, dispose: () => void disposed++ };
  return { fence, finish: () => (isDone = true), disposed: () => disposed };
}

function canvasFrames() {
  const waiting: (() => void)[] = [];
  return {
    afterShownFrame: (task: () => void) => void waiting.push(task),
    show: () => waiting.splice(0).forEach((t) => t()),
  };
}

describe('shownFence', () => {
  it('passes once the GPU ran the frame and the canvas has shown it', () => {
    const gpu = gpuFence();
    const frames = canvasFrames();
    const fence = shownFence(gpu.fence, frames.afterShownFrame);

    gpu.finish();
    expect(fence.isDone()).toBe(false);

    frames.show();
    expect(fence.isDone()).toBe(true);
  });

  it('holds a shown frame until the GPU ran it', () => {
    const gpu = gpuFence();
    const frames = canvasFrames();
    const fence = shownFence(gpu.fence, frames.afterShownFrame);

    frames.show();
    expect(fence.isDone()).toBe(false);
  });

  it('waits on the GPU alone where the canvas reports no shown frame', () => {
    const gpu = gpuFence();
    const fence = shownFence(gpu.fence, null);

    gpu.finish();
    expect(fence.isDone()).toBe(true);
  });

  it('disposes the GPU fence', () => {
    const gpu = gpuFence();
    shownFence(gpu.fence, canvasFrames().afterShownFrame).dispose();

    expect(gpu.disposed()).toBe(1);
  });
});
