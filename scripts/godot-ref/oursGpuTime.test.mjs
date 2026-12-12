import { describe, expect, it } from 'vitest';
import { formatOursGpuTime } from './oursGpuTime.mjs';

const recording = {
  device: {
    gpu: 'ANGLE (Mesa, llvmpipe (LLVM 20.1.2, 256 bits), Vulkan)',
    canvas: { width: 1275, height: 856 },
  },
  gpuSpread: { medianMs: 265.4, lowMs: 250, highMs: 290.12 },
  timings: {
    hasGpuTimer: true,
    steps: [
      { step: '2D shadow atlas', gpuMs: 0.42 },
      { step: 'Scene draw', gpuMs: 258.7 },
      { step: 'Canvas copy', gpuMs: 5.3 },
      { step: 'Other', gpuMs: 0.004 },
    ],
  },
};

describe('formatOursGpuTime', () => {
  it("prints the GPU, the canvas, the frame's spread and each step's mean, the dearest first", () => {
    expect(formatOursGpuTime(recording)).toBe(
      [
        'Our GPU time on ANGLE (Mesa, llvmpipe (LLVM 20.1.2, 256 bits), Vulkan), 1275 x 856',
        '  frame: median 265.40 ms (10th 250.00, 90th 290.12)',
        '  Scene draw: mean 258.70 ms',
        '  Canvas copy: mean 5.30 ms',
        '  2D shadow atlas: mean 0.42 ms',
      ].join('\n')
    );
  });

  it('refuses a recording from a context with no timer query (error case)', () => {
    const untimed = { ...recording, gpuSpread: null, timings: { ...recording.timings, hasGpuTimer: false } };
    expect(() => formatOursGpuTime(untimed)).toThrow(
      'expected GPU times from the previewer, got none: the context offers no timer query'
    );
  });

  it('refuses a recording whose GPU results never arrived (error case)', () => {
    expect(() => formatOursGpuTime({ ...recording, gpuSpread: null })).toThrow(
      'expected GPU times from the previewer, got none: no timer result arrived'
    );
  });
});
