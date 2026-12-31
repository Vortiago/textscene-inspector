import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

const png = 'c'.repeat(64);
const profile = (ms, clears = 1) => ({
  browser: '159.0',
  capture: { fixture: 'level.tscn', gpuTimeFrames: 120, hostCalls: [], saturate: true, draws: true },
  recording: {
    device: {
      url: 'http://localhost:4521/?fixture=level.tscn',
      gpu: 'Intel',
      canvas: { width: 955, height: 756, pixelRatio: 1 },
      storedDepthRead: 'float',
    },
    openingSha256: png,
    warmupFrames: 120,
    mode: 'saturated',
    frames: 120,
    displayTicks: 30,
    frameMs: 10,
    gpuSpread: { lowMs: ms - 1, medianMs: ms, highMs: ms + 1 },
    timings: {
      hasGpuTimer: true,
      gpuSamples: 110,
      gpuDropped: 0,
      gpuPending: 10,
      gpuMs: ms,
      gpuBusyShare: ms / 10,
      steps: [{ step: 'Shadows', gpuMs: ms / 2, drawCallsPerFrame: clears }],
    },
    draws: [{ step: 'Shadows', object: 'Clear', material: 'Sun', gpuMs: ms / 4, callsPerFrame: clears }],
  },
});

describe('blits in GPU capture reports', () => {
  function captured(width, height, callsPerFrame) {
    const report = profile(5);
    report.recording.draws.push({
      step: 'Back buffer copy',
      object: 'Blit',
      material: 'depth ' + width + '×' + height,
      gpuMs: 1,
      callsPerFrame,
      blit: { width, height, colour: false, depth: true, stencil: false },
    });
    return report;
  }

  it('compares the copied pixels when the draw groups change', () => {
    const reports = [captured(955, 756, 1), captured(80, 32, 2)];
    expect(() => compareReports(reports)).toThrow(/Back buffer copy/);
    const { results } = compareReports(reports, { frameOnly: true });
    expect(results.find((row) => row.metric === 'depthBlitPixelsPerFrame')).toMatchObject({
      label: 'GPU frame',
      before: 955 * 756,
      after: 80 * 32 * 2,
    });
    expect(results.find((row) => row.metric === 'blitCallsPerFrame')).toMatchObject({ before: 1, after: 2 });
  });

  it('does not equate a missing measurement to zero pixels', () => {
    const { results } = compareReports([profile(6), captured(80, 32, 2)], { frameOnly: true });
    expect(results.some((row) => row.metric === 'depthBlitPixelsPerFrame')).toBe(false);
  });

  it('compares the first blit with a measured zero', () => {
    const before = profile(6);
    before.recording.blitsRecorded = true;
    const { results } = compareReports([before, captured(80, 32, 2)], { frameOnly: true });
    expect(results.find((row) => row.metric === 'depthBlitPixelsPerFrame')).toMatchObject({
      before: 0,
      after: 80 * 32 * 2,
    });
  });

  it('refuses a malformed depth region even when the command groups differ', () => {
    const reports = [captured(955, 756, 1), captured(80, -1, 2)];
    expect(() => compareReports(reports, { frameOnly: true })).toThrow(
      /GPU recording 2: expected .*blit .*got .*-1/s
    );
  });

  it('validates each measured blit beside a recording without any', () => {
    const invalid = captured(80, -1, 2);
    expect(() => compareReports([profile(6), invalid], { frameOnly: true })).toThrow(/blit/);
    invalid.recording.draws.at(-1).blit = null;
    expect(() => compareReports([invalid, profile(6)], { frameOnly: true })).toThrow(/blit/);
  });
});

function sampled(duration = 2) {
  const report = profile(5);
  const { recording } = report;
  report.capture.cpu = true;
  recording.cpuMs = duration;
  recording.cpuProfile = {
    intervalUs: 1000,
    window: { startTime: 0, endTime: 1200 },
    frames: Array.from({ length: recording.frames }, (_, i) => ({
      startTime: 10 * i,
      duration,
      cpu:
        i % 2
          ? { samples: 1, sites: [{ name: 'draw', source: 'view.ts:1', self: 1, total: 1 }] }
          : { samples: 0, sites: [] },
    })),
  };
  return report;
}

describe('scene work in GPU reports', () => {
  it('compares the counts across the same capture and accepts older reports', () => {
    const full = (updates) => {
      const run = profile(8);
      run.recording.fps = 100;
      Object.assign(run.recording.timings, {
        spatialSceneReadsPerFrame: 2 + updates,
        spatialBlockPacksPerFrame: 6 + updates,
        worldTransformsPerFrame: updates,
        boundsUpdatesPerFrame: updates,
        boundsTestedPerFrame: 10,
        boundsInViewPerFrame: 4,
      });
      return run;
    };
    const work = compareReports([full(1), full(0)]).results;
    expect(work.find((row) => row.metric === 'spatialSceneReadsPerFrame')?.after).toBe(2);
    expect(work.find((row) => row.metric === 'spatialBlockPacksPerFrame')?.after).toBe(6);
    expect(work.find((row) => row.metric === 'boundsUpdatesPerFrame')?.percent).toBe(-100);
    expect(work.find((row) => row.metric === 'fps')?.after).toBe(100);
    expect(
      compareReports([profile(8), full(0)]).results.some((row) => row.metric === 'boundsUpdatesPerFrame')
    ).toBe(false);
    expect(() => compareReports([full(1), full(-1)])).toThrow(/negative/);
  });
});

describe('host activity in GPU reports', () => {
  const recorded = (extra) => {
    const report = profile(8);
    report.recording.host = { processors: 8, available: 4, busyPercent: 10, wallMs: 2500, ...extra };
    return report;
  };

  it('keeps host load with each run even when a platform has no pressure counter', () => {
    const result = compareReports([recorded({}), recorded({ busyPercent: 89, pressurePercent: 32 })]);
    expect(result.setup.host).toEqual({ processors: 8, available: 4 });
    expect(result.coverage[0]).toMatchObject({ hostBusyPercent: 10, hostWallMs: 2500 });
    expect(result.coverage[0]).not.toHaveProperty('hostPressurePercent');
    expect(result.coverage[1]).toMatchObject({ hostBusyPercent: 89, hostPressurePercent: 32 });
  });

  it('rejects different processor counts and malformed host intervals', () => {
    for (const change of [{ processors: 4 }, { available: 1 }])
      expect(() => compareReports([recorded({}), recorded(change)])).toThrow(/environment/);
    for (const change of [{ busyPercent: 101 }, { pressurePercent: -5 }, { wallMs: 0 }])
      expect(() => compareReports([recorded({}), recorded(change)])).toThrow(/host CPU/);
  });
});

describe('CPU frames in GPU reports', () => {
  it('compares the CPU spread including frames too short for a sample', () => {
    const before = sampled();
    const frames = before.recording.cpuProfile.frames;
    frames[0].duration = 0;
    frames[1].duration = 4;
    const result = compareReports([before, sampled(1)]);
    expect(result.coverage[0]).toMatchObject({ cpuSamples: 60, sampledFrames: 60 });
    expect(result.results.filter((r) => r.label === 'CPU frame')).toMatchObject([
      { metric: 'cpuMs', before: 2, after: 1 },
      { metric: 'medianMs', before: 2, after: 1 },
      { metric: 'p90Ms', before: 2, after: 1 },
      { metric: 'maxMs', before: 4, after: 1 },
    ]);
  });

  it.each([
    (r) => r.frames.pop(),
    (r) => (r.frames[0].duration = 3),
    (r) => (r.frames[1].startTime = 1),
    (r) => (r.frames[1].cpu.samples = 2),
    (r) => (r.frames[1].cpu.sites[0].total = 0),
    (r) => (r.window.endTime = 1000),
    (r) => (r.intervalUs = 500),
  ])('rejects incomplete or differently sampled runs', (change) => {
    const after = sampled();
    change(after.recording.cpuProfile);
    expect(() => compareReports([sampled(), after])).toThrow(/CPU|different environment/);
  });

  it('keeps the CPU mean for runs without sampling and refuses to mix the modes', () => {
    const before = profile(3);
    before.recording.cpuMs = 2;
    const after = profile(3);
    after.recording.cpuMs = 1;
    before.recording.timings.steps[0].cpuMs = 1.4;
    expect(() => compareReports([before, after])).toThrow(/Mixed profiled/);
    after.recording.timings.steps[0].cpuMs = 0.3;
    expect(compareReports([before, after]).results).toContainEqual(
      expect.objectContaining({ label: 'Step Shadows', metric: 'cpuMs', before: 1.4, after: 0.3 })
    );
    expect(compareReports([before, after]).results).toContainEqual(
      expect.objectContaining({ label: 'CPU frame', metric: 'cpuMs', before: 2, after: 1 })
    );
    expect(() => compareReports([before, sampled()])).toThrow(/different environment/);
  });
});

describe('GPU recordings in perf:compare', () => {
  it.each([false, true])('compares only like shader playback with frameOnly=%s', (frameOnly) => {
    const legacy = profile(5);
    const held = profile(5);
    held.recording.playShaders = false;
    const playing = profile(5);
    playing.recording.playShaders = true;
    const compare = (a, b) => compareReports([a, b], { frameOnly });
    expect(compare(legacy, held).setup.playShaders).toBe(false);
    expect(compare(playing, playing).setup.playShaders).toBe(true);
    expect(() => compare(legacy, playing)).toThrow(/playShaders/);
    expect(() => compare(playing, held)).toThrow(/playShaders/);
  });

  it('can compare whole frames across a change to the timing steps and draw list', () => {
    const before = profile(8);
    const after = profile(6);
    Object.assign(before.recording, { fps: 90, cpuMs: 10, drawCallsPerFrame: 4 });
    Object.assign(after.recording, { fps: 120, cpuMs: 7, drawCallsPerFrame: 3 });
    after.recording.timings.steps.push({ step: 'Camera cull', gpuMs: 0, drawCallsPerFrame: 0 });
    after.recording.draws[0].object = 'Shadow caster';
    const reports = [before, after];
    expect(() => compareReports(reports)).toThrow(/different cases/);
    const { setup, results } = compareReports(reports, { frameOnly: true });
    expect(setup.frameOnly).toBe(true);
    expect(results.every((row) => row.label === 'GPU frame' || row.label === 'CPU frame')).toBe(true);
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'fps', before: 90, after: 120 }),
        expect.objectContaining({ metric: 'cpuMs', before: 10, after: 7 }),
        expect.objectContaining({ metric: 'medianMs', before: 8, after: 6 }),
        expect.objectContaining({ metric: 'drawCallsPerFrame', before: 4, after: 3 }),
      ])
    );
  });

  it('distinguishes a step’s high percentile from its cost in the slow frames of the whole view', () => {
    const before = profile(8);
    const after = profile(6);
    before.recording.timings.steps[0].gpuSpread = {
      lowMs: 1,
      medianMs: 3,
      highMs: 7,
      slowFrameMeanMs: 2,
    };
    after.recording.timings.steps[0].gpuSpread = {
      lowMs: 0,
      medianMs: 2,
      highMs: 5,
      slowFrameMeanMs: 3,
    };
    const { results } = compareReports([before, after]);
    expect(results.filter((row) => row.label === 'Step Shadows')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'lowMs', before: 1, after: 0 }),
        expect.objectContaining({ metric: 'medianMs', before: 3, after: 2 }),
        expect.objectContaining({ metric: 'highMs', before: 7, after: 5 }),
        expect.objectContaining({ metric: 'slowFrameMeanMs', before: 2, after: 3 }),
      ])
    );
    expect(() => compareReports([profile(8), after])).toThrow('Mixed profiled');
    expect(() => compareReports([before, profile(6)])).toThrow('Mixed profiled');
    const step = after.recording.timings.steps[0];
    step.gpuSpread.highMs = 1;
    expect(() => compareReports([before, after])).toThrow(/spread/);
    step.gpuSpread.highMs = 5;
    delete step.gpuSpread.slowFrameMeanMs;
    expect(() => compareReports([before, after])).toThrow(/measurement/);
    after.recording.timings.steps.push({ step: 'Other', gpuMs: 1, drawCallsPerFrame: 1 });
    step.gpuSpread.slowFrameMeanMs = 3;
    expect(() => compareReports([before, after])).toThrow(/spread/);
  });

  it('distinguishes one point per pixel from a single triangle at the same draw count', () => {
    const before = profile(8);
    const after = profile(3);
    Object.assign(before.recording.timings.steps[0], {
      trianglesPerFrame: 0,
      linesPerFrame: 0,
      pointsPerFrame: 2174080,
    });
    Object.assign(after.recording.timings.steps[0], {
      trianglesPerFrame: 1,
      linesPerFrame: 0,
      pointsPerFrame: 0,
    });
    const { results } = compareReports([before, after]);
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'Step Shadows',
          metric: 'pointsPerFrame',
          before: 2174080,
          after: 0,
        }),
        expect.objectContaining({ label: 'Step Shadows', metric: 'trianglesPerFrame', before: 0, after: 1 }),
        expect.objectContaining({ label: 'Step Shadows', metric: 'linesPerFrame', before: 0, after: 0 }),
      ])
    );
    expect(() => compareReports([profile(7), after])).toThrow('Mixed profiled');
    delete after.recording.timings.steps[0].linesPerFrame;
    expect(() => compareReports([before, after])).toThrow('missing or negative');
  });

  it('compares matched runs across local ports and keeps the sample counts and draw data', () => {
    const right = profile(10);
    right.recording.device.url = 'http://localhost:4527/?fixture=level.tscn';
    right.recording.timings.gpuSamples--;
    right.recording.timings.gpuPending++;
    const result = compareReports([
      profile(13, 2),
      right,
      profile(11, 2),
      profile(8),
      profile(12, 2),
      profile(9),
    ]);
    expect(result).toMatchObject({ pairs: 3, sha256: png });
    expect(result.coverage[1]).toEqual({ gpuSamples: 109, gpuPending: 11, gpuDropped: 0 });
    expect(result.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'medianMs', before: 12, after: 9, percent: -25 }),
        expect.objectContaining({ metric: 'gpuBusyShare', before: 1.2, after: 0.9 }),
        expect.objectContaining({ label: 'Step Shadows', metric: 'gpuMs', before: 6, after: 4.5 }),
        expect.objectContaining({
          label: expect.stringContaining('Clear'),
          metric: 'callsPerFrame',
          before: 2,
          after: 1,
        }),
      ])
    );
  });

  it('compares matched burst and warm-up policies, even if more frames fit the same warm-up', () => {
    const a = profile(9);
    const b = profile(8);
    for (const { recording } of [a, b])
      Object.assign(recording, { framesPerDisplayFrame: 4, calibrationFrames: 120, warmupMs: 1000 });
    b.recording.warmupFrames += 20;
    expect(compareReports([a, b]).setup).toMatchObject({ framesPerDisplayFrame: 4, warmupMs: 1000 });
    b.recording.warmupMs = 500;
    expect(() => compareReports([a, b])).toThrow(/differs|different/);
  });

  it('rejects mismatched counts even for a partial last tick', () => {
    const a = profile(8);
    const b = profile(10);
    for (const { recording } of [a, b])
      Object.assign(recording, {
        displayTicks: 3,
        framesPerDisplayFrame: 40,
        calibrationFrames: 120,
        warmupMs: 1000,
      });
    b.recording.framesPerDisplayFrame = 41;
    b.recording.warmupFrames = 123;
    expect(() => compareReports([a, b])).toThrow(/differs|different/);
  });

  it('compares regular recordings without per-draw queries', () => {
    const a = profile(7);
    delete a.capture.draws;
    delete a.capture.saturate;
    delete a.recording.draws;
    Object.assign(a.recording, { mode: 'display', displayTicks: 120, warmupFrames: 0 });
    expect(compareReports([a, a]).results.find((r) => r.metric === 'medianMs').percent).toBe(0);
  });

  it.each([
    ['image', (r) => (r.recording.openingSha256 = 'a'.repeat(64))],
    ['driver', (r) => (r.recording.device.gpu = 'different')],
    ['canvas', (r) => r.recording.device.canvas.height++],
    ['depth format', (r) => (r.recording.device.storedDepthRead = 'fetched')],
    ['warmup', (r) => r.recording.warmupFrames++],
    ['edits', (r) => r.capture.hostCalls.push({ method: 'hide' })],
    ['mode', (r) => (r.recording.mode = 'display')],
    [
      'draw queries',
      (r) => {
        delete r.capture.draws;
        delete r.recording.draws;
      },
    ],
    ['scene', (r) => (r.capture.fixture = 'other.tscn')],
  ])('rejects a different %s', (_, edit) => {
    const b = profile(6);
    edit(b);
    for (const frameOnly of [false, true])
      expect(() => compareReports([profile(8), b], { frameOnly })).toThrow(/differs|different|Invalid GPU/);
  });

  it.each([
    (r) => (r.recording.timings.gpuSamples = 0),
    (r) => r.recording.timings.gpuPending++,
    (r) => (r.recording.timings.hasGpuTimer = false),
    (r) => r.recording.timings.steps.push({ ...r.recording.timings.steps[0] }),
    (r) => (r.recording.timings.steps[0].gpuMs = null),
    (r) => (r.recording.timings.gpuBusyShare = NaN),
    (r) => (r.recording.gpuSpread.medianMs = -1),
    (r) => (r.recording.displayTicks = 0),
    (r) => (r.recording.playShaders = 'false'),
    (r) => (r.recording.playShaders = null),
    (r) => r.recording.frames++,
    (r) => delete r.recording.openingSha256,
    (r) => delete r.recording.draws,
    (r) => r.recording.draws.push({ ...r.recording.draws[0] }),
    (r) => (r.recording.draws[0].callsPerFrame = -1),
  ])('rejects invalid timings even when both reports agree (case %#)', (breakReport) => {
    const a = profile(9);
    breakReport(a);
    for (const frameOnly of [false, true])
      expect(() => compareReports([a, a], { frameOnly })).toThrow(/Invalid GPU recording 1/);
  });
});
