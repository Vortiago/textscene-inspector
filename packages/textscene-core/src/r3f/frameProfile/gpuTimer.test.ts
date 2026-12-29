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
  it('delivers a paused frame with the gap left out and counts the next whole frame', () => {
    const { gpu, timer, collect, segments, frames } = timedGpu();
    timer.switchTo('draw');
    gpu.advanceGpu(2);
    timer.pause();
    gpu.advanceGpu(11);
    timer.switchTo('clear');
    gpu.advanceGpu(1);
    timer.endFrame(1);
    timer.switchTo('all');
    gpu.advanceGpu(4);
    timer.endFrame(2);
    gpu.resolve();
    expect(collect()).toBe(1);
    expect(frames).toEqual([1, 2]);
    expect(segments).toEqual([
      ['draw', 2_000_000, 1],
      ['clear', 1_000_000, 1],
      ['all', 4_000_000, 2],
    ]);
    expect(gpu.state.overlaps).toBe(0);
  });

  it('counts whole frames after the GPU discards a paused frame (error case)', () => {
    const { gpu, timer, collect, frames } = timedGpu();
    timer.switchTo('draw');
    timer.pause();
    timer.endFrame(1);
    gpu.state.isDisjoint = true;
    expect(collect()).toBe(0);
    gpu.state.isDisjoint = false;
    timer.switchTo('scene');
    timer.endFrame(2);
    timer.switchTo('scene');
    timer.endFrame(3);
    gpu.resolve();
    expect(collect()).toBe(2);
    expect(frames).toEqual([2, 3]);
  });

  it('limits a pause with no open query to the current frame (edge case)', () => {
    const { gpu, timer, collect, frames } = timedGpu();
    timer.pause();
    timer.endFrame(1);
    timer.switchTo('scene');
    timer.endFrame(2);
    gpu.resolve();
    expect(collect()).toBe(1);
    expect(frames).toEqual([2]);
  });

  it('lets a driver take three display ticks to resolve a four-frame burst', () => {
    const { gpu, timer, frames, collect } = timedGpu();
    for (let frame = 0; frame < 12; frame++) {
      timer.switchTo('draw');
      gpu.advanceGpu(1);
      timer.endFrame(frame, frame % 4 === 0);
    }
    gpu.resolve();
    expect(collect()).toBe(12);
    expect(frames).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(timer.pendingSince(0)).toBe(0);
  });

  it('expires all frames of the oldest tick and counts only outstanding frames in a run', () => {
    const { gpu, timer, frames, collect } = timedGpu();
    for (let frame = 1; frame <= 44; frame++) {
      timer.switchTo('draw');
      timer.endFrame(frame, frame % 4 === 1);
    }
    expect(timer.pendingSince(1)).toBe(40);
    expect(timer.pendingSince(39)).toBe(6);
    expect(timer.pendingSince(45)).toBe(0);
    gpu.resolve();
    expect(collect()).toBe(40);
    expect(frames[0]).toBe(5);
  });

  it('keeps a measured burst across driver latency and excludes later submissions from its count', () => {
    const { gpu, timer, frames, collect } = timedGpu();
    for (let i = 0; i < 120; i++) {
      timer.switchTo('draw');
      timer.endFrame(i, i % 4 === 0, true);
    }
    timer.switchTo('following');
    timer.endFrame(120);
    expect(timer.pendingSince(0, 119)).toBe(120);
    gpu.resolve();
    expect(collect()).toBe(121);
    expect(frames[0]).toBe(0);
    expect(frames.at(-1)).toBe(120);
  });

  it('bounds the number of retained draws if results never arrive', () => {
    const { timer } = timedGpu();
    for (let i = 0; i < 640; i++) {
      timer.switchTo('draw');
      timer.endFrame(i, i % 4 === 0, true);
    }
    expect(timer.pendingSince(0)).toBe(256);
  });

  it('limits live queries independently of frame count when timing many draws', () => {
    const { gpu, timer } = timedGpu();
    for (let i = 0; i < 20; i++) {
      for (let j = 0; j < 1024; j++) timer.switchTo('draw');
      timer.endFrame(i, i % 4 === 0, true);
    }
    expect(timer.pendingSince(0)).toBe(16);
    expect(gpu.liveQueries()).toBe(16384);
    timer.dispose();
    expect(gpu.liveQueries()).toBe(0);
  });

  it('retains the existing ten-frame limit at display speed', () => {
    const { gpu, timer, collect } = timedGpu();
    for (let frame = 0; frame < 15; frame++) {
      timer.switchTo('draw');
      timer.endFrame(frame);
    }
    gpu.resolve();
    expect(collect()).toBe(10);
    timer.dispose();
    expect(timer.pendingSince(0)).toBe(0);
  });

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
