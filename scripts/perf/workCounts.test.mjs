import { describe, expect, it } from 'vitest';
import {
  atlasMismatch,
  blitMismatch,
  compareToBudget,
  nodeBuildMismatch,
  parseWorkCounts,
  particleWorkMismatch,
  positionalShadowMismatch,
  spatialPassMismatch,
  staticSceneMismatch,
  renderCountsOf,
} from './workCounts.mjs';

describe('framebuffer blits', () => {
  const canvas = { width: 600, height: 450 };
  const depth = { step: 'Back buffer copy', colour: false, depth: true, stencil: false };
  const colour = { step: 'Scene draw', colour: true, depth: false, stencil: false };
  const expected = [depth, colour];
  const copy = ({ step, ...buffers }, callsPerFrame = 1) => ({
    step,
    blit: { ...canvas, ...buffers },
    callsPerFrame,
  });
  const view = (...draws) => ({ frames: 2, draws, device: { canvas } });

  it('counts every depth region and keeps the colour budget exact', () => {
    const small = copy({ ...depth, width: 30, height: 90 }, 2);
    const large = copy({ ...depth, width: 90, height: 90 });
    const budget = [{ ...depth, regions: { maxCalls: 3, maxFraction: 0.05 } }, colour];
    const complete = view(small, large, copy(colour));
    expect(blitMismatch([complete], 2, budget)).toBeNull();
    for (const bad of [
      view(copy(colour)),
      view(small, large, copy({ ...colour, width: 300 })),
      view(copy(depth), copy(colour)),
      view(small, small, copy(colour)),
      view(large, large, copy(colour)),
      view(copy({ ...depth, width: 90, height: 90 }, 2), copy(colour)),
      view(small, copy({ ...depth, width: 20, stencil: true }), copy(colour)),
      view(copy({ ...depth, width: canvas.width + 1, height: 1 }), copy(colour)),
      view(copy({ ...depth, width: 0, height: 1 }), copy(colour)),
    ]) {
      expect(blitMismatch([complete, bad], 2, budget)).toMatch(/blit/);
    }
  });

  it('sums the rates when a moving reader changes size between frames', () => {
    const budget = [{ ...depth, regions: { maxCalls: 1, maxFraction: 0.01 } }, colour];
    const region = (width, calls = 0.5) => copy({ ...depth, width, height: 100 }, calls);
    const moving = (second) => view(region(20), second, copy(colour));
    expect(blitMismatch([moving(region(25))], 2, budget)).toBeNull();
    expect(blitMismatch([moving(region(35))], 2, budget)).toMatch(/pixels/);
    expect(blitMismatch([moving(region(15, 1))], 2, budget)).toMatch(/calls/);
    for (const calls of [0, -0.5, Infinity, NaN, '0.5']) {
      expect(blitMismatch([moving(region(10, calls))], 2, budget)).toMatch(/blit/);
    }
  });

  it('requires the opaque depth and final colour copies', () => {
    const draws = [copy(colour), { object: 'Blit' }, copy(depth)];
    expect(blitMismatch([view(...draws)], 2, expected)).toBeNull();
    expect(blitMismatch([view(copy(colour))], 2, expected)).toMatch(/blit/);
    expect(blitMismatch([view(copy(depth), copy({ ...colour, depth: true }))], 2, expected)).toMatch(/blit/);
  });

  it('rejects a regional budget with no pixel or call limit', () => {
    const one = view(copy({ ...depth, width: 40 }));
    for (const regions of [{}, { maxCalls: 1 }, { maxFraction: 0.8 }, { maxCalls: 1, maxFraction: 1.5 }]) {
      expect(blitMismatch([one], 2, [{ ...depth, regions }])).toMatch(/budget/);
    }
  });

  it('requires dimensions and complete blit rows in a regional budget', () => {
    const row = copy({ ...depth, width: 40 });
    const budget = [{ ...depth, regions: { maxCalls: 1, maxFraction: 0.2 } }];
    for (const bad of [
      { ...view(row), device: { canvas: {} } },
      { ...view(row), draws: {} },
      view(row, { blit: null }),
      view(row, null),
    ])
      expect(blitMismatch([bad], 2, budget)).toMatch(/blit/);
  });

  it('checks both full-frame copies in each view at its own size', () => {
    const first = view(copy(depth), copy(colour));
    const width = canvas.width / 2;
    const second = view(copy({ ...depth, width }), copy({ ...colour, width }));
    second.device = { canvas: { ...canvas, width } };
    expect(blitMismatch([first, second], 2, expected)).toBeNull();
    expect(blitMismatch([first, view()], 2, expected)).toMatch(/missing/);
    expect(blitMismatch([view(copy(colour)), view(copy(depth))], 2, expected)).toMatch(/missing/);
  });

  it('rejects an extra attachment, a partial copy, a step change or one extra call', () => {
    for (const row of [
      copy({ ...depth, stencil: true }),
      copy({ ...depth, width: canvas.width - 1 }),
      copy({ ...depth, step: colour.step }),
      copy(depth, 0.5),
      copy(depth, 1.5),
    ]) {
      expect(blitMismatch([view(row, copy(colour))], 2, expected)).toMatch(/blit/);
    }
  });

  it('rejects a missing, short or stalled recording in any view', () => {
    const complete = view(copy(depth), copy(colour));
    for (const extra of [{ frames: 2 }, { ...complete, frames: 1 }, { ...complete, stall: true }]) {
      expect(blitMismatch([complete, extra], 2, expected)).toMatch(/incomplete/);
    }
    expect(blitMismatch([], 2, expected)).toMatch(/incomplete/);
  });
});

describe('shadow atlas budgets', () => {
  const view = (depth, colour) => ({
    frames: 30,
    timings: { depthOnlyShadowPassesPerFrame: depth, colourShadowPassesPerFrame: colour },
  });

  it('counts each atlas once across all views', () => {
    expect(atlasMismatch([view(1, 0), view(0, 1)], 30, { depth: 1, colour: 1 })).toBeNull();
  });

  it('rejects dropped casters and even one redundant record upload on a still view', () => {
    const expected = { depth: 0, colour: 1, stationaryCasters: 40 };
    const frame = view(0, 1);
    Object.assign(frame.timings, {
      shadowObjectsPerFrame: 40,
      shadowRecordUploadsPerFrame: 0,
      shadowRecordBytesPerFrame: 0,
    });
    expect(atlasMismatch([frame], 30, expected)).toBeNull();
    frame.timings.shadowRecordUploadsPerFrame = 1 / 30;
    expect(atlasMismatch([frame], 30, expected)).toMatch(/shadowRecordUploads/);
    frame.timings.shadowObjectsPerFrame = 39;
    expect(atlasMismatch([frame], 30, expected)).toMatch(/shadowObjects/);
  });

  it('detects one extra colour write in a timing window', () => {
    expect(atlasMismatch([view(1, 1 / 30)], 30, { depth: 1, colour: 0 })).toMatch(/colourShadowPasses/);
  });

  it('rejects an absent depth pass and an incomplete recording', () => {
    const expected = { depth: 1, colour: 0 };
    expect(atlasMismatch([view(0, 0)], 30, expected)).toMatch(/depthOnlyShadowPasses/);
    expect(atlasMismatch([view(1, 0)], 60, expected)).toMatch(/incomplete/);
  });
});

describe('scene reads by translated materials', () => {
  const expected = { reads: 6, packs: 18 };
  const view = (reads, packs) => ({
    frames: 30,
    timings: { spatialSceneReadsPerFrame: reads, spatialBlockPacksPerFrame: packs },
  });

  it('counts one read and three blocks per translated pass across all views', () => {
    expect(spatialPassMismatch([view(4, 12), view(2, 6)], 30, expected)).toBeNull();
  });

  it('rejects one extra read or pack over the window and a missing pass', () => {
    for (const reads of [6 + 1 / 30, 5])
      expect(spatialPassMismatch([view(reads, 18)], 30, expected)).toMatch(/spatialSceneReadsPerFrame/);
    for (const packs of [18 + 1 / 30, 17, undefined])
      expect(spatialPassMismatch([view(6, packs)], 30, expected)).toMatch(/spatialBlockPacksPerFrame/);
  });

  it('rejects a short recording and a missing counter', () => {
    expect(spatialPassMismatch([view(6, 18)], 60, expected)).toMatch(/incomplete/);
    expect(spatialPassMismatch([{ frames: 30 }], 30, expected)).toMatch(/spatialSceneReadsPerFrame/);
  });
});

describe('node build budgets', () => {
  function recorded(builds, materials = 3) {
    const colour = { pass: 'colour', builds, materials };
    const depth = { pass: 'depth', builds: 2, materials: 1 };
    return { frames: 2, resources: { programs: 1, nodeBuilds: [depth, colour] } };
  }

  it('allows a depth variant to change while the colour materials build once', () => {
    expect(nodeBuildMismatch([recorded(3)], 2, 'colour')).toBeNull();
  });

  it('identifies a repeat in a second view even with the same link count', () => {
    expect(nodeBuildMismatch([recorded(3), recorded(4)], 2, 'colour')).toMatch(/4 for 3/);
  });

  it('rejects missing, empty and partial readings', () => {
    for (const views of [[], [recorded(0, 0)], [{ frames: 2 }], [{ ...recorded(3), stall: true }]]) {
      expect(nodeBuildMismatch(views, 2, 'colour')).toBeTruthy();
    }
    expect(nodeBuildMismatch([recorded(3)], 3, 'colour')).toMatch(/incomplete/);
    expect(nodeBuildMismatch([recorded(3)], 2, 'canvas')).toMatch(/missing/);
  });
});

describe('static scene budgets', () => {
  const still = {
    worldTransformsPerFrame: 0,
    boundsUpdatesPerFrame: 0,
    boundsTestedPerFrame: 3,
    boundsInViewPerFrame: 3,
    steps: [
      { step: 'World transforms', runsPerFrame: 1 },
      { step: 'Camera cull', runsPerFrame: 1 },
    ],
  };
  const check = (changes) => staticSceneMismatch([{ frames: 30, timings: { ...still, ...changes } }], 30, 3);

  it('rejects a camera that drifted past a measured box for even one frame', () => {
    expect(check({ boundsInViewPerFrame: 3 - 1 / 30 })).toMatch(/boundsInView/);
  });

  it('rejects one transform or box rewrite and a skipped cull', () => {
    expect(check({})).toBeNull();
    expect(check({ worldTransformsPerFrame: 1 / 30 })).toMatch(/worldTransforms/);
    expect(check({ boundsUpdatesPerFrame: 1 / 30 })).toMatch(/boundsUpdates/);
    expect(check({ boundsTestedPerFrame: 0 })).toMatch(/boundsTested/);
    expect(check({ steps: [] })).toMatch(/World transforms/);
    expect(check({ steps: [{ step: 'World transforms', runsPerFrame: 2 }] })).toMatch(/World transforms/);
    expect(check({ steps: still.steps.slice(0, 1) })).toMatch(/Camera cull/);
    expect(check({ steps: [still.steps[0], { step: 'Camera cull', runsPerFrame: 2 }] })).toMatch(
      /Camera cull/
    );
    expect(staticSceneMismatch([{ frames: 29, timings: still }], 30, 3)).toMatch(/incomplete/);
    expect(staticSceneMismatch([{ frames: 30 }], 30, 3)).toMatch(/worldTransforms/);
  });
});

describe('positional shadow budgets', () => {
  const idle = {
    positionalShadowUpdatesPerFrame: 0,
    positionalShadowReusesPerFrame: 8,
    tightShadowUpdatesPerFrame: 0,
  };
  const check = (changes = {}) =>
    positionalShadowMismatch([{ frames: 30, timings: { ...idle, ...changes } }], 30, 8);

  it('allows eight retained maps and catches even one unexpected update', () => {
    expect(check()).toBeNull();
    expect(check({ positionalShadowUpdatesPerFrame: 1 / 30 })).toMatch(/positionalShadowUpdates/);
    expect(check({ tightShadowUpdatesPerFrame: 1 / 30 })).toMatch(/tightShadowUpdates/);
  });

  it('rejects missing maps and failed recordings', () => {
    expect(check({ positionalShadowReusesPerFrame: 7 })).toMatch(/positionalShadowReuses/);
    expect(positionalShadowMismatch([], 30, 8)).toMatch(/incomplete/);
    expect(positionalShadowMismatch([{ frames: 30 }], 30, 8)).not.toBeNull();
    expect(positionalShadowMismatch([{ frames: 29, timings: idle }], 30, 8)).toMatch(/incomplete/);
  });
});

describe('particle work budgets', () => {
  const idle = { frames: 30, timings: { particleStepsPerFrame: 0, particleReadbacksPerFrame: 0 } };
  const active = { frames: 30, timings: { particleStepsPerFrame: 2, particleReadbacksPerFrame: 0.5 } };

  it('requires both simulation and pose reads with a live emitter in view', () => {
    expect(particleWorkMismatch([idle, active], 30, 'active')).toBeNull();
    expect(particleWorkMismatch([idle], 30, 'active')).toMatch(/particleSteps/);
  });

  it.each(['particleStepsPerFrame', 'particleReadbacksPerFrame'])('catches a single stray %s', (key) => {
    const stray = { ...idle, timings: { ...idle.timings, [key]: 1 / 30 } };
    expect(particleWorkMismatch([idle], 30, 'idle')).toBeNull();
    expect(particleWorkMismatch([idle, stray], 30, 'idle')).toContain(key);
  });

  it('never mistakes missing data or a stalled renderer for idle particles', () => {
    for (const views of [[], [{ frames: 30 }], [{ ...idle, frames: 29 }], [{ ...idle, stall: true }]]) {
      expect(particleWorkMismatch(views, 30, 'idle')).toBeTruthy();
    }
  });
});

/** An overlay snapshot: the draws total, then each row's step, CPU ms, GPU ms, draws and runs. */
const SNAPSHOT = {
  drawCalls: '12 draws',
  sceneRenders: '0 scene renders',
  programs: '4 programs',
  rows: [
    ['Shadows', '0.40', '–', '3', '1'],
    ['Other', '1.20', '–', '9', '1'],
  ],
};

const WORK = {
  drawCalls: 12,
  sceneRenders: 0,
  programs: 4,
  steps: { Shadows: { drawCalls: 3, runs: 1 }, Other: { drawCalls: 9, runs: 1 } },
};

describe('parseWorkCounts', () => {
  it('catches a return to one point per pixel at the same draw count', () => {
    const step = 'Back buffer copy';
    const read = (points) =>
      parseWorkCounts(
        {
          ...SNAPSHOT,
          rows: [[step, '0.1', '2.1', '1', '1']],
          geometry: [
            ['Scene draw', '3000', '0', '12'],
            [step, '1', '0', points],
          ],
        },
        [step]
      );
    const current = read('0');
    expect(current.steps[step]).toEqual({ drawCalls: 1, runs: 1, points: 0 });
    expect(compareToBudget(read('2174080'), current).overruns).toEqual([
      'Back buffer copy points: 2174080, budget 0',
    ]);
    expect(
      compareToBudget(read('2174080'), { ...current, steps: { [step]: { drawCalls: 1, runs: 1 } } }).overruns
    ).toHaveLength(1);
  });

  it('requires selected geometry rows for active draws and ignores unrelated points', () => {
    const snapshot = { ...SNAPSHOT, geometry: [['Other', '2', '0', '500']] };
    expect(() => parseWorkCounts(snapshot, ['Shadows'])).toThrow('Shadows points');
    expect(parseWorkCounts(snapshot)).toEqual(WORK);
    const idle = { ...SNAPSHOT, rows: [['Scene draw', '0', '0', '0', '1']] };
    expect(parseWorkCounts(idle, ['Scene draw']).steps['Scene draw']).toEqual({ drawCalls: 0, runs: 1 });
  });

  it("reads the frame's draw calls and each step's draw calls and runs", () => {
    expect(parseWorkCounts(SNAPSHOT)).toEqual(WORK);
  });

  it('reads the scene renders per frame, the React work a pan must not cause', () => {
    expect(parseWorkCounts({ ...SNAPSHOT, sceneRenders: '0.8 scene renders' }).sceneRenders).toBe(0.8);
  });

  it('keeps the decimal of a count that differs between the frames of a window', () => {
    const snapshot = { ...SNAPSHOT, drawCalls: '12.5 draws', rows: [['Fog', '0.10', '–', '0.5', '0.5']] };
    expect(parseWorkCounts(snapshot).steps.Fog).toEqual({ drawCalls: 0.5, runs: 0.5 });
  });

  it('leaves out a row with no runs, which holds only a late GPU result (edge case)', () => {
    const snapshot = {
      ...SNAPSHOT,
      rows: [...SNAPSHOT.rows, ['Reflection probes', '0.00', '5.00', '0', '0']],
    };
    expect(parseWorkCounts(snapshot)).toEqual(WORK);
  });

  it('refuses a snapshot taken before the first window, with no count to read (error case)', () => {
    expect(() => parseWorkCounts({ drawCalls: '', sceneRenders: '', programs: '', rows: [] })).toThrow(
      'expected a number in the draws total, got ""'
    );
  });
});

describe('compareToBudget', () => {
  it('passes work that matches its budget', () => {
    expect(compareToBudget(WORK, WORK)).toEqual({ overruns: [], slack: [] });
  });

  it('names each count over its budget, with the budget and the measured value', () => {
    const measured = { ...WORK, drawCalls: 14, steps: { ...WORK.steps, Shadows: { drawCalls: 5, runs: 1 } } };
    expect(compareToBudget(measured, WORK).overruns).toEqual([
      'draw calls: 14, budget 12',
      'Shadows draw calls: 5, budget 3',
    ]);
  });

  it('names scene renders over their budget', () => {
    expect(compareToBudget({ ...WORK, sceneRenders: 1 }, WORK).overruns).toEqual([
      'scene renders: 1, budget 0',
    ]);
  });

  it('names programs over their budget, each one a compile the scene pays for at load', () => {
    expect(compareToBudget({ ...WORK, programs: 6 }, WORK).overruns).toEqual(['programs: 6, budget 4']);
  });

  it('names React commits over a budget that lists none', () => {
    expect(compareToBudget({ ...WORK, reactCommits: 0.5 }, WORK).overruns).toEqual([
      'React commits: 0.5, budget 0',
    ]);
  });

  it('counts a step the budget does not list as over a budget of zero', () => {
    const measured = { ...WORK, steps: { ...WORK.steps, Fog: { drawCalls: 2, runs: 1 } } };
    expect(compareToBudget(measured, WORK).overruns).toEqual([
      'Fog draw calls: 2, budget 0',
      'Fog runs: 1, budget 0',
    ]);
  });

  it('names a count under its budget as slack, which an update takes in (edge case)', () => {
    const measured = { drawCalls: 9, programs: 4, steps: { Other: { drawCalls: 9, runs: 1 } } };
    expect(compareToBudget(measured, WORK)).toEqual({
      overruns: [],
      slack: ['draw calls: 9, budget 12', 'Shadows draw calls: 0, budget 3', 'Shadows runs: 0, budget 1'],
    });
  });
});

describe('renderCountsOf', () => {
  it('keeps the scene renders of a sweep and leaves its draws, which change with the frame', () => {
    expect(renderCountsOf(WORK)).toEqual({ sceneRenders: WORK.sceneRenders });
  });

  it('compares a sweep budget by its renders and commits alone', () => {
    const sweep = { sceneRenders: 0, reactCommits: 0 };
    expect(compareToBudget({ ...sweep, reactCommits: 0.08 }, sweep).overruns).toEqual([
      'React commits: 0.08, budget 0',
    ]);
  });
});
