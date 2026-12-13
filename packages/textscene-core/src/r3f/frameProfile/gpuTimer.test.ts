import { describe, expect, it } from 'vitest';
import { timerContext } from './frameProfile.testkit.js';
import { GpuTimer } from './gpuTimer.js';

function timedGpu() {
  const gpu = timerContext();
  const gl = gpu.renderer.getContext() as WebGL2RenderingContext;
  const timer = GpuTimer.create<string>(gl)!;
  const segments: [string, number, number][] = [];
  const frames: number[] = [];
  const collect = () =>
    timer.collect(
      (key, ns, frame) => segments.push([key, ns, frame]),
      (frame) => frames.push(frame)
    );
  return { gpu, timer, segments, frames, collect };
}

describe('GpuTimer', () => {
  it('keeps the submission number of each segment through delayed collection and reuse', () => {
    const { gpu, timer, segments, frames, collect } = timedGpu();
    timer.switchTo('sky');
    gpu.advanceGpu(1);
    timer.switchTo('scene');
    gpu.advanceGpu(2);
    timer.endFrame(7);
    timer.switchTo('fog');
    gpu.advanceGpu(3);
    timer.endFrame(9);
    expect(collect()).toBe(0);
    gpu.resolve();
    expect(collect()).toBe(2);
    timer.switchTo('shadow');
    gpu.advanceGpu(4);
    timer.endFrame(10);
    gpu.resolve();
    expect(collect()).toBe(1);
    expect(frames).toEqual([7, 9, 10]);
    expect(segments).toEqual([
      ['sky', 1_000_000, 7],
      ['scene', 2_000_000, 7],
      ['fog', 3_000_000, 9],
      ['shadow', 4_000_000, 10],
    ]);
    expect(gpu.liveQueries()).toBe(3);
    timer.dispose();
    expect(gpu.liveQueries()).toBe(0);
  });

  it('drops all disjoint samples and removes their keys before reusing the queries (error case)', () => {
    const { gpu, timer, segments, collect } = timedGpu();
    timer.switchTo('old');
    gpu.advanceGpu(15);
    timer.endFrame(1);
    gpu.resolve();
    gpu.state.isDisjoint = true;
    expect(collect()).toBe(0);
    gpu.state.isDisjoint = false;
    timer.switchTo('new');
    gpu.advanceGpu(1);
    timer.endFrame(2);
    gpu.resolve();
    expect(collect()).toBe(1);
    expect(segments).toEqual([['new', 1_000_000, 2]]);
    expect(gpu.liveQueries()).toBe(1);
    timer.dispose();
  });

  it('releases pooled, pending and still open queries when a view closes (edge case)', () => {
    const { gpu, timer, collect } = timedGpu();
    timer.switchTo('pooled');
    timer.switchTo('pooled');
    timer.switchTo('pooled');
    timer.endFrame(8);
    gpu.resolve();
    collect();
    timer.switchTo('pending');
    timer.endFrame(9);
    timer.switchTo('open');
    timer.dispose();
    expect(gpu.liveQueries()).toBe(0);
    expect(collect()).toBe(0);
  });
});
