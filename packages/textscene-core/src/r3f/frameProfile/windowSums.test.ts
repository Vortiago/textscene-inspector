import { describe, expect, it } from 'vitest';
import { add, NS_PER_MS, statsOf, WindowSums } from './windowSums.js';

/** Sums of `frames` frames of 16 ms each, 4 ms of CPU and 2 draw calls each. */
function steadySums(frames: number): WindowSums {
  const sums = new WindowSums();
  sums.frames = frames;
  sums.intervals = frames;
  sums.intervalMs = 16 * frames;
  sums.cpuMs = 4 * frames;
  sums.drawCalls = 2 * frames;
  return sums;
}

describe('WindowSums.gpuMsPerFrame', () => {
  it('spreads a GPU time over the frames whose results arrived', () => {
    const sums = new WindowSums();
    sums.gpuFrames = 4;

    expect(sums.gpuMsPerFrame(8 * NS_PER_MS)).toBe(2);
  });

  it('is null while no GPU result has arrived (edge case)', () => {
    expect(new WindowSums().gpuMsPerFrame(8 * NS_PER_MS)).toBeNull();
  });
});

describe('statsOf', () => {
  it('keeps GPU time over the frame interval visible when results arrive late', () => {
    const sums = steadySums(5);
    sums.gpuFrames = 2;
    sums.gpuNs = 40 * NS_PER_MS;
    expect(statsOf(sums, 0, { hasGpuTimer: true }).timings?.gpuBusyShare).toBe(1.25);
  });

  it('leaves the GPU share unknown when frames have no elapsed interval (edge case)', () => {
    const sums = steadySums(2);
    sums.intervalMs = 0;
    sums.gpuFrames = 1;
    sums.gpuNs = 4 * NS_PER_MS;
    expect(statsOf(sums, 0, { hasGpuTimer: true }).timings?.gpuBusyShare).toBeNull();
  });

  it('gives the per-frame means of the sums', () => {
    expect(statsOf(steadySums(10), 0, null)).toMatchObject({ frameMs: 16, cpuMs: 4, drawCallsPerFrame: 2 });
  });

  it('leaves out the timings when they did not run (edge case)', () => {
    expect(statsOf(steadySums(10), 0, null)).not.toHaveProperty('timings');
  });

  it('gives the texture uploads per frame in the timings', () => {
    const sums = steadySums(10);
    sums.uploads = 30;
    expect(statsOf(sums, 0, { hasGpuTimer: true }).timings?.uploadsPerFrame).toBe(3);
  });

  it('keeps the Other row with no GPU time when no result arrived (error case)', () => {
    const { timings } = statsOf(steadySums(10), 0, { hasGpuTimer: true });

    expect(timings).toEqual({
      gpuMs: null,
      gpuBusyShare: null,
      gpuSamples: 0,
      hasGpuTimer: true,
      uploadsPerFrame: 0,
      uploadedTexelsPerFrame: 0,
      uniformBufferUploadsPerFrame: 0,
      uniformBufferBytesPerFrame: 0,
      sceneRendersPerFrame: 0,
      shadowDrawCallsPerFrame: 0,
      shadowObjectsPerFrame: 0,
      shadowRecordUploadsPerFrame: 0,
      shadowRecordBytesPerFrame: 0,
      positionalShadowUpdatesPerFrame: 0,
      positionalShadowReusesPerFrame: 0,
      spatialSceneReadsPerFrame: 0,
      spatialBlockPacksPerFrame: 0,
      worldTransformsPerFrame: 0,
      boundsUpdatesPerFrame: 0,
      boundsTestedPerFrame: 0,
      boundsInViewPerFrame: 0,
      tightShadowUpdatesPerFrame: 0,
      depthOnlyShadowPassesPerFrame: 0,
      colourShadowPassesPerFrame: 0,
      particleStepsPerFrame: 0,
      particleReadbacksPerFrame: 0,
      steps: [
        {
          step: 'Other',
          cpuMs: 0,
          gpuMs: null,
          runsPerFrame: 1,
          drawCallsPerFrame: 0,
          trianglesPerFrame: 0,
          linesPerFrame: 0,
          pointsPerFrame: 0,
        },
      ],
    });
  });
});

describe('add', () => {
  it('adds to the sum at a key', () => {
    const sums = new Map([['Shadows', 2]]);
    add(sums, 'Shadows', 3);

    expect(sums.get('Shadows')).toBe(5);
  });

  it('starts a key with no sum at zero (edge case)', () => {
    const sums = new Map<string, number>();
    add(sums, 'Shadows', 3);

    expect(sums.get('Shadows')).toBe(3);
  });
});
