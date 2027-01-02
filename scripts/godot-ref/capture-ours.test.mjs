import { describe, expect, it, vi } from 'vitest';
import {
  framesWritesOf,
  onlyRecording,
  parseArgs,
  profileCanvas,
  timedCapture,
  timeOursIn,
} from './capture-ours.mjs';
import { GPU_TIME_DEFAULT_FRAMES, GPU_TIME_WARMUP_FRAMES } from './gpuTime.mjs';
import { formatFrameCpu } from '../perf/frameCpu.mjs';

describe('ref:ours --time', () => {
  it('accepts a fractional instant in a still', () => {
    expect(parseArgs(['a.tscn', '--2d', '--time', '3.2']).shaderTime).toBe(3.2);
  });

  it('refuses an invalid instant', () => {
    expect(() => parseArgs(['a.tscn', '--time', '-1'])).toThrow(/--time needs/);
  });

  it('refuses a held clock while timing the GPU', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--time', '0'])).toThrow(/--time.*--gpu-time/);
    expect(() => timeOursIn(null, null, { shaderTime: 0 }, 12)).toThrow(/--time.*--gpu-time/);
  });
});

describe('ref:ours --shadow-maps', () => {
  it('requests shadow maps in the selected view without an effects read', () => {
    expect(parseArgs(['fixture.tscn', '--shadow-maps', 'maps', '--frame'])).toMatchObject({
      stageSelection: 'shadows',
      effectStages: 'maps',
      frame: true,
    });
  });

  it.each([[], ['a', '--effect-stages', 'b'], ['a', '--gpu-time'], ['a', '--out', 'image.png']])(
    'keeps a readback separate from another capture %s',
    (...args) => {
      expect(() => parseArgs(['fixture.tscn', '--shadow-maps', ...args])).toThrow(
        /--shadow-maps|--effect-stages/
      );
    }
  );
});

describe('ref:ours --effect-stages', () => {
  it('accepts one directory and the same view as a separate timing run', () => {
    expect(
      parseArgs(['fixture.tscn', '--effect-stages', 'stages', '--canvas', '319x237', '--frame'])
    ).toMatchObject({
      effectStages: 'stages',
      canvas: { width: 319, height: 237 },
      frame: true,
      gpuTimeFrames: 0,
    });
  });

  it.each([
    [],
    ['--frame'],
    ['out', '--effect-stages', 'other'],
    ['out', '--gpu-time'],
    ['out', '--out', 'test.png'],
    ['out', '--probe', '2,6'],
  ])('rejects ignored options and missing output paths, extra args %s', (...extra) => {
    expect(() => parseArgs(['fixture.tscn', '--effect-stages', ...extra])).toThrow('--effect-stages');
  });
});

describe('framesWritesOf', () => {
  const settle = { settle: true };
  const write = { path: 'Box', property: 'position', text: 'Vector3(8, 0, 0)' };
  it.each([
    ['a write to a framed scene', { frame: true, hostCalls: [settle, write] }, true],
    ['a settle alone', { frame: true, hostCalls: [settle] }, false],
    ['no host call', { frame: true }, false],
    ['a 2D scene', { frame: true, canvas2D: true, hostCalls: [write] }, false],
    ['no --frame', { hostCalls: [write] }, false],
  ])('decides the fit after the writes for %s', (_, capture, isAsked) => {
    expect(framesWritesOf(capture)).toBe(isAsked);
  });
});

describe('ref:ours --gpu-time', () => {
  it('refuses a timed In-game view whose Play shaders toggle is disabled', () => {
    const inGameFrame = { width: 320, height: 180 };
    expect(() => timeOursIn(null, null, { inGameFrame }, 12)).toThrow(/--gpu-time.*In-game/);
  });

  it('can repeat a run on the comparison driver at a known canvas size', () => {
    const args = parseArgs(['--canvas', '95x216', 'a.tscn', '--gpu-time', '240', '--lavapipe']);
    expect(args).toMatchObject({
      fixture: 'a.tscn',
      canvas: { width: 95, height: 216 },
      gpuTimeFrames: 240,
      lavapipe: true,
    });
    expect(parseArgs(['a.tscn', '--gpu-time'])).not.toHaveProperty('lavapipe');
    expect(() => parseArgs(['a.tscn', '--lavapipe'])).toThrow('--lavapipe needs --gpu-time');
  });

  it.each([undefined, '0x720', '20x-1', '80x2.4', '20x20x2', '999999999999999999x1'])(
    'rejects an invalid canvas size of %s',
    (size) => {
      expect(() => parseArgs(['a.tscn', '--gpu-time', '--canvas', size])).toThrow('--canvas');
    }
  );

  it('matches a timed 2D stage to the requested size while preserving its project layout', () => {
    const args = parseArgs(['a.tscn', '--canvas', '1470x1263', '--2d', '--gpu-time']);
    expect(args.canvas2D).toBe(true);
    expect(args.canvas2DFrame).toEqual({ width: 1470, height: 1263 });
    expect(args.stageFitsFrame).toBe(true);
    expect(parseArgs(['a.tscn', '--2d', '--gpu-time'])).not.toHaveProperty('stageFitsFrame');
    expect(() => parseArgs(['a.tscn', '--canvas', '1x1', '--2d'])).toThrow('--gpu-time');
  });

  it('allows extra frames only for a GPU timing run', () => {
    expect(parseArgs(['a.tscn', '--saturate', '--gpu-time', '24'])).toMatchObject({
      gpuTimeFrames: 24,
      saturate: true,
    });
    expect(() => parseArgs(['a.tscn', '--saturate'])).toThrow('--saturate needs --gpu-time');
  });

  it('enables CPU samples only on request for a timing run', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '--cpu'])).toMatchObject({ cpu: true });
    expect(parseArgs(['a.tscn', '--gpu-time'])).not.toHaveProperty('cpu');
    expect(() => parseArgs(['a.tscn', '--cpu'])).toThrow('--cpu needs --gpu-time');
  });

  it('draws a CPU-profiled run on the page thread, where the profile samples', () => {
    expect(timedCapture({ fixture: 'a.tscn', cpu: true })).toMatchObject({ renderThread: 'page' });
    expect(timedCapture({ fixture: 'a.tscn' })).not.toHaveProperty('renderThread');
  });

  it('accepts an explicit number of frames per display tick on either side of the scene', () => {
    for (const args of [
      ['a.tscn', '--saturate', '12'],
      ['--saturate', '12', 'a.tscn'],
    ]) {
      expect(parseArgs([...args, '--gpu-time'])).toMatchObject({ fixture: 'a.tscn', saturate: 12 });
    }
  });

  it.each(['1', '-1', '2.5', '0', '65', 'NaN'])('rejects an invalid burst of %s', (value) => {
    expect(() => parseArgs(['a.tscn', '--saturate', value, '--gpu-time'])).toThrow('--saturate');
  });

  it('keeps per-draw queries optional and specific to timing runs', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '--draws', '--saturate'])).toMatchObject({
      draws: true,
      saturate: true,
    });
    expect(() => parseArgs(['a.tscn', '--draws'])).toThrow('--draws needs --gpu-time');
  });

  it('keeps settle points between edits', () => {
    const { hostCalls } = parseArgs([
      'a.tscn',
      '--set',
      'A:visible=true',
      '--settle',
      '--set',
      'A:visible=false',
    ]);
    expect(hostCalls.map((c) => c.text ?? c.settle)).toEqual(['true', true, 'false']);
  });

  it('records the default frames when no count follows the flag, as ref:godot does', () => {
    expect(parseArgs(['a.tscn', '--2d', '--gpu-time']).gpuTimeFrames).toBe(GPU_TIME_DEFAULT_FRAMES);
  });

  it('records the count that follows the flag', () => {
    expect(parseArgs(['a.tscn', '--gpu-time', '60', '--2d']).gpuTimeFrames).toBe(60);
  });

  it('keeps the timed view and the ordered edits with its JSON report', () => {
    const args = parseArgs([
      'a.tscn',
      '--gpu-time',
      '--report',
      'rows.json',
      '--camera',
      '1,2,3',
      '--set',
      'Sun:light_energy=0.5',
      '--set',
      'Sun:visible=false',
    ]);
    expect(args).toMatchObject({
      fixture: 'a.tscn',
      report: 'rows.json',
      gpuTimeFrames: GPU_TIME_DEFAULT_FRAMES,
      camera: [1, 2, 3],
      hostCalls: [
        { path: 'Sun', property: 'light_energy', text: '0.5' },
        { path: 'Sun', property: 'visible', text: 'false' },
      ],
    });
  });

  it.each([
    ['--report', 'stats.json'],
    ['--gpu-time', '--report'],
    ['--report', '--gpu-time'],
    ['--gpu-time', '--report', 'one.json', '--report', 'two.json'],
  ])('requires one path and a timing run for %j', (...args) => {
    expect(() => parseArgs(['a.tscn', ...args])).toThrow(/--report/);
  });

  it('records nothing without the flag', () => {
    expect(parseArgs(['a.tscn']).gpuTimeFrames).toBe(0);
  });

  it('can keep the opening PNG of a GPU run beside its report', () => {
    const args = ['a.tscn', '--gpu-time', '--report', 'stats.json'];
    expect(parseArgs(args)).not.toHaveProperty('opening');
    expect(parseArgs([...args, '--opening', 'start.png'])).toMatchObject({
      opening: 'start.png',
      report: 'stats.json',
    });
    expect(() => parseArgs([...args, '--opening', './stats.json'])).toThrow(/--opening/);
  });

  it.each([
    ['--opening', 'start.png'],
    ['--gpu-time', '--opening'],
    ['--opening', '--gpu-time'],
    ['--gpu-time', '--opening', 'one.png', '--opening', 'two.png'],
  ])('requires a timed run and one opening PNG for %j', (...args) => {
    expect(() => parseArgs(['a.tscn', ...args])).toThrow(/--opening needs/);
  });

  it('keeps pixel probes and image captures separate from the timing run', () => {
    const refusal = '--gpu-time cannot take --probe or --out';
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--probe', '1,2'])).toThrow(refusal);
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--out', 'a.png'])).toThrow(refusal);
    expect(() => parseArgs(['a.tscn', '--gpu-time', '--lavapipe', '--out', 'a.png'])).toThrow(refusal);
  });

  it('takes the one recording a page with one timed canvas returns', () => {
    expect(onlyRecording([{ frames: 30 }])).toEqual({ frames: 30 });
  });

  it('refuses a page with more than one timed canvas (error case)', () => {
    expect(() => onlyRecording([{}, {}])).toThrow('expected one timed canvas on the page, got 2');
  });

  it('refuses a count that is not a whole number (error case)', () => {
    expect(() => parseArgs(['a.tscn', '--gpu-time', '1.5'])).toThrow(
      '--gpu-time needs a whole number, got "1.5"'
    );
  });
});

describe('profileCanvas', () => {
  function cpuSession() {
    const profile = {
      startTime: 1000000,
      endTime: 1100000,
      nodes: [{ id: 1, callFrame: { functionName: 'draw', url: '', lineNumber: 0, columnNumber: 0 } }],
      samples: [1, 1, 1, 1, 1, 1],
      timeDeltas: [2000, 9000, 1000, 3000, 6000, 9000],
    };
    const session = {
      send: vi.fn(async (name) => {
        if (name === 'Profiler.stop') return { profile };
        if (name === 'Performance.getMetrics') return { metrics: [{ name: 'NavigationStart', value: 1 }] };
      }),
      detach: vi.fn(),
    };
    return {
      session,
      context: () => ({ newCDPSession: async () => session }),
      url: () => 'http://localhost/',
    };
  }

  it('counts only samples within the measured frames and aggregates call sites', async () => {
    const sample = cpuSession();
    const evaluate = vi.fn(async () => [{ frames: 2, cpuFrames: { startMs: [10, 20], durationMs: [4, 2] } }]);
    const result = await profileCanvas({ ...sample, evaluate }, 2, { cpu: true });
    expect(evaluate.mock.calls[0][1].options).toMatchObject({ frames: 2, cpuFrames: true });
    expect(result).not.toHaveProperty('cpuFrames');
    expect(result.cpuProfile.frames.map((f) => f.cpu.samples)).toEqual([2, 1]);
    expect(formatFrameCpu(result.cpuProfile)).toContain('3 / 3   draw (browser)');
    expect(sample.session.detach).toHaveBeenCalledOnce();
  });

  it('releases the sampler on an interrupted recording or missing frame times', async () => {
    for (const evaluate of [
      async () => {
        throw new Error('stopped recording');
      },
      async () => [{ frames: 2 }],
    ]) {
      const sample = cpuSession();
      await expect(profileCanvas({ ...sample, evaluate }, 2, { cpu: true })).rejects.toThrow(
        /stopped recording|Expected CPU times/
      );
      expect(sample.session.send).toHaveBeenLastCalledWith('Profiler.stop');
      expect(sample.session.detach).toHaveBeenCalledOnce();
    }
  });

  const page = { evaluate: (run, options) => run(options) };

  async function record(replies, options, opening) {
    const calls = [];
    vi.stubGlobal('textscene', {
      profile: async (options) => {
        calls.push(options);
        return replies.shift();
      },
    });
    try {
      return { result: await profileCanvas(page, 80, options, opening), calls };
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('leaves a regular profile at one request', async () => {
    const one = { frames: 80, mode: 'display', displayTicks: 80 };
    expect(await record([[one]])).toEqual({ result: one, calls: [{ frames: 80, waitForGpu: true }] });
  });

  it('checks the recorded canvas against the requested size', async () => {
    const canvas = { width: 95, height: 216 };
    const one = { device: { canvas: { ...canvas, pixelRatio: 1 } } };
    expect((await record([[one]], { canvas })).result).toEqual(one);
    await expect(record([[one]], { canvas: { width: 96, height: 216 } })).rejects.toThrow('96x216');
    await expect(record([[one]], { canvas: { width: 95, height: 215 } })).rejects.toThrow('95x215');
    await expect(record([[{}]], { canvas })).rejects.toThrow('95x216');
  });

  it.each([false, true])(
    'keeps the opening image hash and warmup with the timings (saturated %s)',
    async (saturate) => {
      const one = {
        frames: 80,
        mode: saturate ? 'saturated' : 'display',
        displayTicks: saturate ? 20 : 80,
        warmupFrames: saturate ? 480 : 0,
      };
      const { result } = await record(saturate ? [[{}], [one]] : [[one]], { saturate }, Buffer.from('abc'));
      expect(result).toEqual({
        ...one,
        calibrationFrames: saturate ? GPU_TIME_WARMUP_FRAMES : 0,
        openingSha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      });
    }
  );

  it('measures at display speed before picking an automatic count', async () => {
    const one = { frames: 80, mode: 'saturated', displayTicks: 20 };
    expect(
      await record([[{ mode: 'display', frames: GPU_TIME_WARMUP_FRAMES }], [one]], { saturate: true })
    ).toEqual({
      result: one,
      calls: [
        { frames: GPU_TIME_WARMUP_FRAMES, waitForGpu: true },
        { frames: 80, waitForGpu: true, saturate: true },
      ],
    });
  });

  it('passes an explicit count through without a calibration run', async () => {
    const one = { frames: 80, mode: 'saturated', displayTicks: 10, framesPerDisplayFrame: 8 };
    expect(await record([[one]], { saturate: 8 })).toEqual({
      result: one,
      calls: [{ frames: 80, waitForGpu: true, saturate: 8 }],
    });
    await expect(record([[one]], { saturate: 4 })).rejects.toThrow('expected 4 frames per display tick');
  });

  it('times individual draws in the report when requested', async () => {
    const one = { mode: 'saturated', displayTicks: 20, frames: 80, draws: [] };
    const run = await record([[{}], [one]], { draws: true, saturate: true });
    expect(run.result).toBe(one);
    expect(run.calls).toEqual([
      { frames: GPU_TIME_WARMUP_FRAMES, waitForGpu: true },
      { frames: 80, waitForGpu: true, draws: true, saturate: true },
    ]);
  });

  it('refuses a capture from a preview that ignores the extra frames', async () => {
    await expect(record([[{}], [{ mode: 'display' }]], { saturate: true })).rejects.toThrow('saturated');
  });

  it('refuses a capture with no timed view', async () => {
    await expect(record([[]])).rejects.toThrow('one timed canvas');
  });
});
