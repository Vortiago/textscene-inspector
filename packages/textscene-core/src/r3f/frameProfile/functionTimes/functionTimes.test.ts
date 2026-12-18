import { describe, expect, it } from 'vitest';
import { functionTimesOf, type ProfilerTrace } from './functionTimes';
import type { SourceMap } from './sourceMap';

const SCRIPT = 'https://preview.example/assets/index-abc.js';

/** Frames 0 `loop`, 1 `draw` called by it, 2 `light` called by `draw`; stack 2 is loop > draw > light. */
const TRACE: ProfilerTrace = {
  resources: [SCRIPT],
  frames: [
    { name: 'loop', resourceId: 0, line: 1, column: 1 },
    { name: 'draw', resourceId: 0, line: 1, column: 5 },
    { name: 'light', resourceId: 0, line: 1, column: 13 },
  ],
  stacks: [{ frameId: 0 }, { frameId: 1, parentId: 0 }, { frameId: 2, parentId: 1 }],
  samples: [
    { timestamp: 0, stackId: 2 },
    { timestamp: 10, stackId: 2 },
    { timestamp: 20, stackId: 1 },
    { timestamp: 30, stackId: 0 },
    { timestamp: 40 },
  ],
};

/** Generated column 12 of line 1 maps to `renderLights` at line 5 of `lights.ts`; column 0 to line 1. */
const MAP: SourceMap = {
  sources: ['../../packages/textscene-core/src/r3f/lights.ts'],
  names: ['outer', 'renderLights'],
  mappings: 'AAAAA,UAIEC',
};

/** Five samples over two frames of 25 ms: each sample is 5 ms of a frame. */
const OPTIONS = {
  intervalMs: 10,
  frameMs: 25,
  frames: 2,
  lastFrameAt: 40,
  sourceMaps: new Map<string, SourceMap>(),
};

function rowOf(times: ReturnType<typeof functionTimesOf>, name: string) {
  return times.functions.find((time) => time.name === name);
}

describe('functionTimesOf', () => {
  it("gives each function's own time per frame: the samples it was running in", () => {
    const light = rowOf(functionTimesOf(TRACE, OPTIONS), 'light');
    expect(light?.selfMs).toBe(10);
  });

  it("gives each function's total time per frame: the samples it was on the stack in", () => {
    const loop = rowOf(functionTimesOf(TRACE, OPTIONS), 'loop');
    expect([loop?.selfMs, loop?.totalMs]).toEqual([5, 20]);
  });

  it('lists the functions by own time, longest first, then by total time', () => {
    const names = functionTimesOf(TRACE, OPTIONS).functions.map((time) => time.name);
    expect(names).toEqual(['light', 'loop', 'draw']);
  });

  it('counts the samples outside any script as idle', () => {
    expect(functionTimesOf(TRACE, OPTIONS)).toMatchObject({ samples: 5, idleSamples: 1 });
  });

  it('counts only the samples of the recorded frames, the last before the last frame (edge case)', () => {
    const times = functionTimesOf(TRACE, { ...OPTIONS, frames: 1 });
    expect(times.samples).toBe(3);
    expect(rowOf(times, 'light')).toBeUndefined();
  });

  it('counts no sample after the last recorded frame, as a view that stopped drawing leaves (edge case)', () => {
    const times = functionTimesOf(TRACE, { ...OPTIONS, frames: 1, lastFrameAt: 20 });
    expect(times.samples).toBe(3);
    expect(times.idleSamples).toBe(0);
    expect(rowOf(times, 'light')?.selfMs).toBeCloseTo(50 / 3);
  });

  it('counts a function once per sample, however often it recurses (edge case)', () => {
    const recursive: ProfilerTrace = {
      ...TRACE,
      stacks: [{ frameId: 0 }, { frameId: 0, parentId: 0 }],
      samples: [{ timestamp: 0, stackId: 1 }],
    };
    expect(rowOf(functionTimesOf(recursive, OPTIONS), 'loop')?.totalMs).toBe(25);
  });

  it("names a function and its source line through the script's source map", () => {
    const sourceMaps = new Map([[SCRIPT, MAP]]);
    const light = rowOf(functionTimesOf(TRACE, { ...OPTIONS, sourceMaps }), 'renderLights');
    expect(light?.source).toBe('core/src/r3f/lights.ts:5');
  });

  it('keeps the minified name and position of a script without a source map (edge case)', () => {
    const light = rowOf(functionTimesOf(TRACE, OPTIONS), 'light');
    expect(light?.source).toBe('index-abc.js:1:13');
  });

  it("names the browser's own work, which has no script, by its name alone (edge case)", () => {
    const native: ProfilerTrace = {
      ...TRACE,
      frames: [{ name: 'texImage2D' }],
      stacks: [{ frameId: 0 }],
      samples: [{ timestamp: 0, stackId: 0 }],
    };
    expect(functionTimesOf(native, OPTIONS).functions[0]?.source).toBe('browser');
  });

  it('merges two minified functions that map to one source function', () => {
    const twice: ProfilerTrace = {
      ...TRACE,
      frames: [
        { name: 'a', resourceId: 0, line: 1, column: 13 },
        { name: 'b', resourceId: 0, line: 1, column: 15 },
      ],
      stacks: [{ frameId: 0 }, { frameId: 1 }],
      samples: [
        { timestamp: 0, stackId: 0 },
        { timestamp: 10, stackId: 1 },
      ],
    };
    const times = functionTimesOf(twice, { ...OPTIONS, sourceMaps: new Map([[SCRIPT, MAP]]) });
    expect(times.functions.map((time) => [time.name, time.selfMs])).toEqual([['renderLights', 25]]);
  });

  it('keeps the minified name of code a segment maps to no source (edge case)', () => {
    const unmapped = { ...MAP, mappings: 'AAAAA,K,KAIEC' };
    const helper: ProfilerTrace = {
      ...TRACE,
      frames: [{ name: 'h', resourceId: 0, line: 1, column: 7 }],
      stacks: [{ frameId: 0 }],
      samples: [{ timestamp: 0, stackId: 0 }],
    };
    const times = functionTimesOf(helper, { ...OPTIONS, sourceMaps: new Map([[SCRIPT, unmapped]]) });
    expect(times.functions[0]).toMatchObject({ name: 'h', source: 'index-abc.js:1:7' });
  });

  it("names a dependency's source by its package path, after the package store's folders", () => {
    const store = {
      ...MAP,
      sources: ['../../node_modules/.pnpm/three@0.187.0/node_modules/three/build/three.module.js'],
    };
    const light = rowOf(
      functionTimesOf(TRACE, { ...OPTIONS, sourceMaps: new Map([[SCRIPT, store]]) }),
      'renderLights'
    );
    expect(light?.source).toBe('three/build/three.module.js:5');
  });

  it('names an anonymous function as anonymous (edge case)', () => {
    const anonymous: ProfilerTrace = { ...TRACE, frames: [{ name: '', resourceId: 0, line: 1, column: 1 }] };
    const times = functionTimesOf(
      { ...anonymous, stacks: [{ frameId: 0 }], samples: [{ timestamp: 0, stackId: 0 }] },
      OPTIONS
    );
    expect(times.functions[0]?.name).toBe('(anonymous)');
  });

  it('names an anonymous function as anonymous, not by the first name its start maps to (edge case)', () => {
    const arrow: ProfilerTrace = {
      ...TRACE,
      frames: [{ name: '', resourceId: 0, line: 1, column: 13 }],
      stacks: [{ frameId: 0 }],
      samples: [{ timestamp: 0, stackId: 0 }],
    };
    const times = functionTimesOf(arrow, { ...OPTIONS, sourceMaps: new Map([[SCRIPT, MAP]]) });
    expect(times.functions[0]).toMatchObject({ name: '(anonymous)', source: 'core/src/r3f/lights.ts:5' });
  });
});
