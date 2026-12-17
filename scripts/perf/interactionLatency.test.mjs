import { describe, expect, it } from 'vitest';
import { summariseResponsiveness } from './interactionLatency.mjs';

// Each test starts its clicks at distinct times, so the start time names the interaction.
const click = (startTime, duration) => ({
  name: 'pointerdown',
  startTime,
  duration,
  interactionId: startTime,
});

const inputsOf = (events) => events.map(({ startTime }) => startTime);

describe('summariseResponsiveness', () => {
  it('splits interactions at the first drawn frame', () => {
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      events: [click(100, 600), click(900, 300), click(1200, 16)],
      inputs: [100, 900, 1200],
      longTasks: [],
    });
    expect(report.duringLoad.interactions).toBe(2);
    expect(report.afterLoad.interactions).toBe(1);
  });

  it('gives the slowest interaction and the nearest-rank 95th percentile', () => {
    const events = Array.from({ length: 20 }, (_, i) => click(i * 10, (i + 1) * 8));
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      inputs: inputsOf(events),
      events,
      longTasks: [],
    });
    expect(report.duringLoad.maxMs).toBe(160);
    expect(report.duringLoad.p95Ms).toBe(152);
    expect(report.duringLoad.p50Ms).toBe(80);
  });

  it('counts each interaction once, at its slowest event', () => {
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      events: [
        { name: 'pointerdown', startTime: 100, duration: 40, interactionId: 7 },
        { name: 'click', startTime: 180, duration: 48, interactionId: 7 },
      ],
      inputs: [100],
      longTasks: [],
    });
    expect(report.duringLoad).toMatchObject({ interactions: 1, maxMs: 48 });
  });

  it('adds the blocking time of each long task over 50 ms before the first frame', () => {
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      inputs: [],
      events: [],
      longTasks: [
        { startTime: 0, duration: 250 },
        { startTime: 400, duration: 50 },
        { startTime: 2000, duration: 900 },
      ],
    });
    expect(report.duringLoad).toMatchObject({ longTasks: 2, longestTaskMs: 250, blockingMs: 200 });
  });

  it('refuses a run with no first drawn frame', () => {
    expect(() =>
      summariseResponsiveness({ firstFrameMs: null, inputs: [], events: [], longTasks: [] })
    ).toThrow('expected the time of the first drawn frame, got null');
  });

  it('counts an input with no Event Timing entry at the 16 ms threshold, its upper bound', () => {
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      inputs: [100, 200],
      events: [click(100, 96)],
      longTasks: [],
    });
    expect(report.duringLoad).toMatchObject({ interactions: 2, p50Ms: 16, maxMs: 96 });
  });

  it('counts a slow click whose pointerdown was too fast to report at the click', () => {
    const report = summariseResponsiveness({
      firstFrameMs: 1000,
      inputs: [100, 400],
      events: [{ name: 'click', startTime: 104, duration: 208, interactionId: 3 }],
      longTasks: [],
    });
    expect(report.duringLoad).toMatchObject({ interactions: 2, maxMs: 208, p50Ms: 16 });
  });
});
