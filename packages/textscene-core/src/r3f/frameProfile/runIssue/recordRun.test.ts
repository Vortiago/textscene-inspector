import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { FrameProfile } from '../frameProfile';
import { startFrameProfile, timerContext } from '../frameProfile.testkit';
import { recordRun } from './recordRun';

/** The frames a run averages: two seconds at 60 frames a second. */
const RUN_FRAMES = 120;

const started: FrameProfile[] = [];

afterEach(() => {
  for (const profile of started.splice(0)) profile.stop();
  vi.unstubAllGlobals();
});

/** A timed view whose every frame draws `Floor` for 2 ms of GPU time. */
function floorView() {
  const gpu = timerContext();
  const renderer = gpu.renderer;
  renderer.renderBufferDirect = () => gpu.advanceGpu(2);
  const profile = startFrameProfile(renderer, () => {});
  started.push(profile);
  const floor = new THREE.Mesh();
  floor.name = 'Floor';
  const material = new THREE.MeshBasicMaterial();
  let frame = 0;
  return () => {
    profile.beginFrame(frame++ * 16);
    renderer.renderBufferDirect(
      new THREE.Camera(),
      new THREE.Scene(),
      new THREE.BufferGeometry(),
      material,
      floor,
      { start: 0, count: Infinity }
    );
    gpu.resolve();
    profile.endFrame();
    return frame;
  };
}

/** Draws frames until the run `start` returns settles, a tick apart, so its second recording starts. */
async function drawUntilSettled<T>(
  drawFrame: () => number,
  start: () => Promise<T>
): Promise<{ result: T; frames: number }> {
  const run = start();
  let isSettled = false;
  const markSettled = () => (isSettled = true);
  // Both arms, not `finally`: its derived promise would reject unhandled beside `await run`.
  run.then(markSettled, markSettled);
  let frames = 0;
  while (!isSettled && frames < 4 * RUN_FRAMES) {
    frames = drawFrame();
    await Promise.resolve();
  }
  return { result: await run, frames };
}

describe('recordRun', () => {
  it("adds each draw's GPU time to a recording of the view's frames", async () => {
    const { result } = await drawUntilSettled(floorView(), recordRun);
    expect(result.views[0]!.frames).toBe(RUN_FRAMES);
    expect(result.views[0]!.draws?.map((draw) => [draw.object, draw.gpuMs])).toEqual([['Floor', 2]]);
  });

  it('times the draws in frames after those it averages, so their queries cost those frames nothing', async () => {
    const { frames } = await drawUntilSettled(floorView(), recordRun);
    expect(frames).toBeGreaterThanOrEqual(2 * RUN_FRAMES);
  });

  it('samples the functions over the frames it averages, and stops before the draws are timed', async () => {
    let framesDrawn = 0;
    let framesAtStop = -1;
    vi.stubGlobal(
      'Profiler',
      class {
        readonly sampleInterval = 10;
        stop = () => {
          framesAtStop = framesDrawn;
          return Promise.resolve({ resources: [], frames: [], stacks: [], samples: [] });
        };
      }
    );
    const drawFrame = floorView();
    await drawUntilSettled(() => (framesDrawn = drawFrame()), recordRun);
    expect(framesAtStop).toBeGreaterThanOrEqual(RUN_FRAMES);
    expect(framesAtStop).toBeLessThan(RUN_FRAMES + 3);
  });

  it('joins the run in progress when pressed again, so two runs never time each other (edge case)', async () => {
    let second: Promise<unknown> | null = null;
    const startTwice = () => {
      const first = recordRun();
      second = recordRun();
      return first;
    };
    const { result } = await drawUntilSettled(floorView(), startTwice);
    expect(await second).toBe(result);
  });
});
