import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

const copy = (gpuMs) => ({ step: 'Canvas copy', cpuMs: 0.1, gpuMs, drawCallsPerFrame: 1 });
const scene = { step: 'Scene', cpuMs: 0.2, gpuMs: 3, drawCallsPerFrame: 8 };
const gpuSpread = { lowMs: 1, medianMs: 2, highMs: 3, slowFrameMeanMs: 2.8 };

function live(...stepsByView) {
  return {
    fixture: 'world.tscn',
    browser: 'test',
    warmup: 30,
    frames: 60,
    inGame: false,
    playShaders: false,
    views: stepsByView.map((steps) => ({
      device: { gpu: 'test', canvas: { width: 640, height: 360 }, url: 'http://localhost:4351/' },
      frames: 60,
      mode: 'display',
      fps: 60,
      frameMs: 16.67,
      cpuMs: 1,
      drawCallsPerFrame: 9,
      timings: { gpuMs: 6, particleStepsPerFrame: 0, particleReadbacksPerFrame: 0, steps },
    })),
  };
}

const steps = { steps: true };

describe('CPU frame intervals in a live view', () => {
  function recording(slowInterval = 32) {
    const run = live([scene]);
    const startMs = [];
    const durationMs = [];
    let start = 2000;
    for (let i = 0; i < run.frames; i++) {
      startMs.push(start);
      durationMs.push(i % 2 === 0 ? 4 : 12);
      start += i % 2 === 0 ? 16 : slowInterval;
    }
    run.views[0].cpuFrames = { startMs, durationMs };
    return run;
  }

  it('separates start intervals from the gaps after the preceding CPU draw', () => {
    const { results } = compareReports([recording(), recording(16)], steps);
    const metric = (key) => results.find((row) => row.metric === key);
    expect(metric('frameIntervalMedianMs')).toMatchObject({ before: 16, after: 16 });
    expect(metric('frameIntervalP90Ms')).toMatchObject({ before: 32, after: 16 });
    expect(metric('cpuGapMedianMs')).toMatchObject({ before: 12, after: 12 });
    expect(metric('cpuGapP90Ms')).toMatchObject({ before: 20, after: 12 });
  });

  it('requires the same CPU timing option on both runs', () => {
    expect(() => compareReports([live([scene]), recording()])).toThrow(/different/);
  });

  it.each([
    ['missing start', (times) => times.startMs.pop()],
    ['missing duration', (times) => times.durationMs.pop()],
    ['overlap', ({ startMs, durationMs }) => (durationMs[0] = startMs[1] - startMs[0] + 1)],
    ['nonfinite start', (times) => (times.startMs[0] = NaN)],
    ['negative final duration', (times) => (times.durationMs[times.durationMs.length - 1] = -1)],
  ])('rejects a CPU window with %s', (_, damage) => {
    const bad = recording();
    damage(bad.views[0].cpuFrames);
    expect(() => compareReports([recording(), bad])).toThrow(/CPU/);
  });
});

describe('framebuffer copies in the draw window', () => {
  const depth = (width, height, callsPerFrame = 1) => ({
    step: 'Back buffer copy',
    blit: { width, height, colour: false, depth: true, stencil: false },
    callsPerFrame,
  });
  const final = {
    step: 'Scene draw',
    blit: { width: 640, height: 360, colour: true, depth: true, stencil: true },
    callsPerFrame: 1,
  };
  function recorded(...draws) {
    const run = live([scene]);
    const { device, mode, frames } = run.views[0];
    return { ...run, drawViews: [{ device, mode, frames, draws }] };
  }

  it('sums moving regions by attachment without counting a combined blit twice', () => {
    const before = recorded(depth(640, 360), final);
    const after = recorded(depth(60, 30, 2), depth(40, 10, 0.5), final);
    const { results } = compareReports([before, after], steps);
    const metric = (key) => results.find((row) => row.metric === key);
    expect(metric('blitCallsPerFrame')).toMatchObject({ before: 2, after: 3.5 });
    expect(metric('depthBlitPixelsPerFrame')).toMatchObject({ before: 460800, after: 234200 });
    expect(metric('colourBlitPixelsPerFrame')).toMatchObject({ before: 230400, after: 230400 });
    expect(metric('stencilBlitPixelsPerFrame')).toMatchObject({ before: 230400, after: 230400 });
  });

  it('omits the counters when a report has no draw window', () => {
    const { results } = compareReports([recorded(final), live([scene])], steps);
    expect(results.some((row) => row.metric === 'blitCallsPerFrame')).toBe(false);
  });

  it('validates a measured blit beside a live report without a draw window', () => {
    expect(() => compareReports([recorded(depth(30, -1)), live([scene])], steps)).toThrow(/blit/);
  });

  it('does not report a saving when an older recorder skipped blits', () => {
    const { results } = compareReports([recorded(final), recorded({ object: 'Blit' })], steps);
    expect(results.some((row) => row.metric === 'depthBlitPixelsPerFrame')).toBe(false);
  });

  it('counts a measured zero when the last blit disappears', () => {
    const after = recorded({ object: 'Box', callsPerFrame: 1 });
    after.drawViews[0].blitsRecorded = true;
    const { results } = compareReports([recorded(final), after], steps);
    expect(results.find((row) => row.metric === 'blitCallsPerFrame')).toMatchObject({
      before: 1,
      after: 0,
    });
    expect(results.find((row) => row.metric === 'depthBlitPixelsPerFrame')).toMatchObject({
      before: 640 * 360,
      after: 0,
    });
  });

  it('identifies the recording, expected input and faulty row', () => {
    expect(() => compareReports([recorded(final), recorded(null)], steps)).toThrow(
      /recording 2: expected .*draw .*got null/
    );
    expect(() => compareReports([recorded(depth(-10, 2)), recorded(final)], steps)).toThrow(
      /recording 1: expected .*blit .*got .*-10/s
    );
  });

  it('refuses a short, mismatched or malformed draw window', () => {
    for (const invalid of [
      { frames: 59 },
      { stall: true },
      { draws: {} },
      { draws: [null] },
      { draws: [depth(-10, 2)] },
      { draws: [depth(2, 2, NaN)] },
      { device: { gpu: 'other' } },
    ]) {
      const second = recorded(final);
      Object.assign(second.drawViews[0], invalid);
      expect(() => compareReports([recorded(final), second], steps)).toThrow(/Invalid .*\b(blit|draw)\b/);
    }
  });

  it('requires the frame and draw windows to cover the same views', () => {
    const report = recorded(final);
    report.drawViews.push(report.drawViews[0]);
    expect(() => compareReports([recorded(final), report], steps)).toThrow(/draw/);
  });
});

describe('live frame steps in perf:compare', () => {
  const host = { processors: 8, available: 4, wallMs: 2000, busyPercent: 10 };
  const measured = (extra) => ({ ...live([scene]), host: { ...host, ...extra } });

  function timedView(medianMs) {
    const run = live([{ ...copy(2), gpuSpread }]);
    run.views[0].gpuSpread = { lowMs: 3, medianMs, highMs: 12 };
    return run;
  }

  it('compares whole-frame percentiles separately from those of each step', () => {
    const { results } = compareReports([timedView(8), timedView(6)], steps);
    const median = (label) => results.find((row) => row.label === label && row.metric === 'medianMs');
    expect(median('world.tscn view 1')).toMatchObject({ before: 8, after: 6, percent: -25 });
    expect(median('world.tscn view 1 Step Canvas copy')).toMatchObject({ before: 2, after: 2, percent: 0 });
  });

  it('keeps the common metrics for older reports without frame percentiles', () => {
    const { results } = compareReports([timedView(8), live([scene])]);
    expect(results.some((row) => row.metric === 'gpuMs')).toBe(true);
    expect(results.some((row) => row.metric === 'medianMs')).toBe(false);
  });

  it('rejects an inconsistent whole-frame GPU spread', () => {
    expect(() => compareReports([timedView(8), timedView(13)])).toThrow(/inconsistent GPU spread/);
    const untimed = timedView(6);
    untimed.views[0].timings.gpuMs = null;
    expect(() => compareReports([untimed, untimed])).toThrow(/without GPU frame time/);
  });

  it('reports machine activity for each recording outside the frame metrics', () => {
    const busy = measured({ busyPercent: 83, pressurePercent: 34, wallMs: 2500 });
    const { coverage, results } = compareReports([measured(), busy], steps);
    expect(coverage).toEqual([
      { processors: 8, available: 4, hostBusyPercent: 10, hostWallMs: 2000 },
      { processors: 8, available: 4, hostBusyPercent: 83, hostPressurePercent: 34, hostWallMs: 2500 },
    ]);
    expect(results).toEqual(compareReports([live([scene]), live([scene])], steps).results);
  });

  it('keeps old recordings in place and checks the processors of all measured runs', () => {
    const legacy = live([scene]);
    expect(compareReports([legacy, measured()]).coverage).toEqual([
      null,
      expect.objectContaining({ hostBusyPercent: 10 }),
    ]);
    for (const change of [{ processors: 4 }, { available: 2 }])
      expect(() => compareReports([legacy, measured(), legacy, measured(change)])).toThrow(/environment/);
  });

  it('rejects an invalid host interval even beside an old recording', () => {
    for (const value of [null, {}, { ...host, busyPercent: -1 }])
      expect(() => compareReports([{ ...live([scene]), host: value }, live([scene])])).toThrow(/host CPU/);
  });

  it('requires the same editor gesture and motion for each timed run', () => {
    const pan = { name: 'pan-3d', step: 1, shiftKey: true, moves: true, button: 1, target: 'canvas' };
    const moving = { ...live([scene]), gesture: pan };
    expect(compareReports([moving, moving], steps).setup.gesture).toEqual(pan);
    for (const other of [live([scene]), { ...moving, gesture: { ...pan, step: 2 } }])
      expect(() => compareReports([moving, other])).toThrow(/different environment or workload.*gesture/);
  });

  it('pairs runs with the same opening scene and rejects a different one or a direct load', () => {
    const switched = { ...live([scene]), from: 'plane.tscn' };
    expect(compareReports([switched, switched], steps).setup.from).toBe('plane.tscn');
    for (const other of [live([scene]), { ...live([scene]), from: 'box.tscn' }])
      expect(() => compareReports([switched, other], steps)).toThrow(
        /different environment or workload.*from/
      );
  });

  it.each(['', '  ', 7, 'world.tscn'])('rejects an invalid opening scene %j', (from) => {
    const invalid = { ...live([scene]), from };
    expect(() => compareReports([invalid, invalid])).toThrow(/Invalid live frame recording/);
  });

  it.each([null, {}, { name: ' ' }])('rejects a recording without a gesture name %j', (gesture) => {
    const invalid = { ...live([scene]), gesture };
    expect(() => compareReports([invalid, invalid])).toThrow(/Invalid live frame recording/);
  });

  it('matches steps by name within each view, independent of their order', () => {
    const before = live([scene, copy(2)], [copy(1)]);
    const after = live([copy(1), scene], [copy(1)]);
    const { results } = compareReports([before, after], steps);
    const copies = results.filter((row) => row.metric === 'gpuMs' && row.label.endsWith('Canvas copy'));
    expect(copies.map((row) => row.percent)).toEqual([-50, 0]);
  });

  it('compares CPU and draw counts when neither side has GPU times', () => {
    const report = live([{ ...copy(null), gpuSpread: null }]);
    report.views[0].timings.gpuMs = null;
    const { results } = compareReports([report, report], steps);
    const metrics = results.filter((row) => row.label.endsWith('Canvas copy')).map((row) => row.metric);
    expect(metrics).toEqual(expect.arrayContaining(['cpuMs', 'drawCallsPerFrame']));
    expect(metrics).not.toContain('gpuMs');
  });

  it('requires CPU time when no GPU timer was available', () => {
    const report = live([{ step: 'Canvas copy', gpuMs: null, drawCallsPerFrame: 1 }]);
    report.views[0].timings.gpuMs = null;
    expect(() => compareReports([report, report], steps)).toThrow(/missing CPU time/);
  });

  it('rejects a GPU sample without a GPU frame time even when CPU time is available', () => {
    const report = live([copy(2)]);
    report.views[0].timings.gpuMs = null;
    expect(() => compareReports([report, report], steps)).toThrow(/timed step without GPU frame time/);
  });

  it('marks the comparison and checks the spread of each timed step', () => {
    const report = live([{ ...copy(2), gpuSpread }]);
    const { setup, results } = compareReports([report, report], steps);
    expect(setup.steps).toBe(true);
    expect(results.find((row) => row.metric === 'slowFrameMeanMs')?.before).toBe(2.8);
    expect(() => compareReports([report, live([copy(1)])], steps)).toThrow(/Mixed profiled/);
  });

  it('rejects a spread whose low time exceeds the median', () => {
    const report = live([{ ...copy(2), gpuSpread: { ...gpuSpread, lowMs: 2.5 } }]);
    expect(() => compareReports([report, report], steps)).toThrow(/inconsistent GPU spread for Canvas copy/);
  });

  it('rejects a missing spread within a recording that measured spreads', () => {
    const report = live([scene, { ...copy(2), gpuSpread }]);
    expect(() => compareReports([report, report], steps)).toThrow(
      /missing or inconsistent GPU spread for Scene/
    );
  });

  it('keeps a frame comparison available with an old report or different steps', () => {
    const reports = [live(undefined), live([copy(1)])];
    expect(compareReports(reports).results.some((row) => row.metric === 'frameMs')).toBe(true);
    expect(() => compareReports(reports, steps)).toThrow(/step/i);
    expect(() => compareReports([live([scene]), live([copy(1)])], steps)).toThrow(/differs/);
  });

  it('reserves the steps option for live recordings', () => {
    const capture = { recording: live([scene]).views[0] };
    expect(() => compareReports([capture, capture], steps)).toThrow(/live frame recordings/);
  });

  it.each([[copy(1), copy(2)], [copy(-1)], [copy(null)], [{ ...copy(1), step: '' }]])(
    'rejects ambiguous steps or invalid samples, case %#',
    (...invalid) => {
      const report = live(invalid);
      expect(() => compareReports([report, report], steps)).toThrow(/step/i);
    }
  );
});

describe('CPU samples in a live view', () => {
  function measured(duration = 1) {
    const report = live([scene]);
    report.renderThread = 'page';
    const view = report.views[0];
    view.cpuMs = duration;
    view.cpuProfile = {
      intervalUs: 1000,
      window: { startTime: 0, endTime: report.frames * 16 },
      frames: Array.from({ length: report.frames }, (_, i) => ({
        startTime: i * 16,
        duration,
        cpu: { samples: 1, sites: [{ self: 1, total: 1 }] },
      })),
    };
    return report;
  }

  it('compares the recorded frame durations and reports sample coverage', () => {
    const { results, coverage } = compareReports([measured(4), measured(2)], steps);
    expect(results.find(({ metric }) => metric === 'medianMs')).toMatchObject({ before: 4, after: 2 });
    expect(coverage[0]).toMatchObject({ cpuSamples: 60, sampledFrames: 60 });
  });

  it('keeps CPU coverage when a run has no host counters and compares all known hosts', () => {
    const host = { processors: 8, available: 4, wallMs: 2000, busyPercent: 10 };
    const known = { ...measured(), host };
    const unknown = measured();
    for (const pair of [
      [known, unknown],
      [unknown, known],
    ]) {
      const { coverage } = compareReports(pair, steps);
      expect(coverage.map((run) => run.cpuSamples)).toEqual([60, 60]);
      expect(coverage[pair.indexOf(known)].processors).toBe(8);
      expect(coverage[pair.indexOf(unknown)].processors).toBeUndefined();
    }
    const other = { ...known, host: { ...host, available: 3 } };
    expect(() => compareReports([unknown, known, unknown, other], steps)).toThrow(/workload .*host/);
  });

  it('rejects truncated profiles, profiles spanning two views and worker samples', () => {
    const short = measured();
    short.views[0].cpuProfile.frames.pop();
    expect(() => compareReports([short, measured()])).toThrow(/every frame/);
    const two = measured();
    two.views.push(two.views[0]);
    expect(() => compareReports([two, measured()])).toThrow(/one page view/);
    expect(() => compareReports([{ ...measured(), renderThread: undefined }, measured()])).toThrow(
      /one page view/
    );
  });

  it('keeps sampled windows apart from unsampled windows and different intervals', () => {
    const noSamples = measured();
    delete noSamples.views[0].cpuProfile;
    expect(() => compareReports([measured(), noSamples])).toThrow(/different/);
    const other = measured();
    other.views[0].cpuProfile.intervalUs *= 2;
    expect(() => compareReports([measured(), other])).toThrow(/different/);
  });

  it('compares shadow work that both versions measured', () => {
    function shadows(calls) {
      const run = live([scene]);
      Object.assign(run.views[0].timings, {
        shadowObjectsPerFrame: 48,
        shadowDrawCallsPerFrame: calls,
        shadowRecordUploadsPerFrame: 1,
        shadowRecordBytesPerFrame: 1024,
      });
      return run;
    }
    const metric = 'shadowDrawCallsPerFrame';
    const { results } = compareReports([shadows(48), shadows(16)]);
    expect(results.find((row) => row.metric === metric)).toMatchObject({ before: 48, after: 16 });
    expect(compareReports([live([scene]), shadows(16)]).results.some((row) => row.metric === metric)).toBe(
      false
    );
  });
});
