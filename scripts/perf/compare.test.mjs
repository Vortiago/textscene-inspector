import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

const setup = { node: 'v24.0.0', cpu: 'test', warmup: 1, samples: 2 };
const camera = { name: 'camera', checksum: 0, cameraSha256: 'abc', ms: [4, 8] };
const energy = { name: 'light', checksum: 1, packedSha256: 'def', ms: [5, 6] };
const light = (change = {}) => ({ ...setup, results: [{ ...camera, ...change }, energy] });
const shader = (change = {}) => ({
  ...setup,
  materials: 16,
  results: [
    { phase: 'material', kind: 'spatial', distinct: true, defaultsSha256: '123', ms: [1, 5], ...change },
  ],
});

describe('compareReports', () => {
  it('reserves the frame-only option for GPU recordings', () => {
    expect(() => compareReports([light(), light()], { frameOnly: true })).toThrow(/GPU/);
  });

  it('pairs live frame counts by view, including an idle view and missing GPU timers', () => {
    const view = (steps) => ({
      device: { gpu: 'test', canvas: { width: 640, height: 360 }, url: 'http://localhost:4351/' },
      frames: 60,
      mode: 'display',
      fps: 60,
      frameMs: 16.67,
      cpuMs: 1,
      drawCallsPerFrame: 5,
      timings: { gpuMs: null, particleStepsPerFrame: steps, particleReadbacksPerFrame: steps / 2 },
    });
    const live = {
      fixture: 'cloud.tscn',
      browser: 'test',
      warmup: 30,
      frames: 60,
      inGame: true,
      playShaders: true,
      views: [view(1), view(5)],
    };
    const next = { ...live, views: [view(1), view(0)] };
    const withCulling = (updates) => ({
      ...live,
      views: live.views.map((v) => ({
        ...v,
        timings: {
          ...v.timings,
          spatialSceneReadsPerFrame: 2 + updates,
          spatialBlockPacksPerFrame: 6 + updates,
          worldTransformsPerFrame: updates,
          boundsUpdatesPerFrame: updates,
          boundsTestedPerFrame: 10,
          boundsInViewPerFrame: 4,
        },
      })),
    });
    const work = compareReports([withCulling(1 / 60), withCulling(0)]).results;
    expect(work.find((row) => row.metric === 'spatialSceneReadsPerFrame')?.after).toBe(2);
    expect(work.find((row) => row.metric === 'spatialBlockPacksPerFrame')?.after).toBe(6);
    const partial = withCulling(0);
    delete partial.views[1].timings.spatialBlockPacksPerFrame;
    const paired = compareReports([withCulling(1), partial]).results;
    expect(paired.filter((row) => row.metric === 'spatialBlockPacksPerFrame')).toHaveLength(1);
    expect(paired.filter((row) => row.metric === 'spatialSceneReadsPerFrame')).toHaveLength(2);
    expect(work.find((row) => row.metric === 'worldTransformsPerFrame')?.percent).toBe(-100);
    expect(work.filter((row) => row.metric === 'boundsInViewPerFrame').map((row) => row.after)).toEqual([
      4, 4,
    ]);
    expect(
      compareReports([live, withCulling(0)]).results.some((row) => row.metric === 'boundsTestedPerFrame')
    ).toBe(false);
    const withShadows = (updates) => ({
      ...live,
      views: live.views.map((v) => ({
        ...v,
        timings: {
          ...v.timings,
          positionalShadowUpdatesPerFrame: updates,
          positionalShadowReusesPerFrame: 8 - updates,
          tightShadowUpdatesPerFrame: 0,
          colourShadowPassesPerFrame: updates ? 1 : 0,
          depthOnlyShadowPassesPerFrame: updates ? 0 : 1,
        },
      })),
    });
    const maps = compareReports([withShadows(8), withShadows(0)]).results;
    expect(maps.find((row) => row.metric === 'colourShadowPassesPerFrame')?.percent).toBe(-100);
    expect(maps.find((row) => row.metric === 'depthOnlyShadowPassesPerFrame')?.after).toBe(1);
    expect(maps.find((row) => row.metric === 'positionalShadowUpdatesPerFrame')?.percent).toBe(-100);
    expect(maps.find((row) => row.metric === 'positionalShadowReusesPerFrame')?.after).toBe(8);
    expect(
      compareReports([live, withShadows(0)]).results.some((row) =>
        ['tightShadowUpdatesPerFrame', 'colourShadowPassesPerFrame'].includes(row.metric)
      )
    ).toBe(false);
    const { results } = compareReports([live, next]);
    expect(results.filter((r) => r.metric === 'particleStepsPerFrame').map((r) => r.percent)).toEqual([
      0, -100,
    ]);
    expect(results.some((r) => r.metric === 'gpuMs')).toBe(false);
    expect(() => compareReports([live, { ...next, renderThread: 'page' }])).toThrow(/renderThread/);
    expect(() => compareReports([live, { ...next, views: [view(1), { ...view(0), frames: 59 }] }])).toThrow(
      /Invalid live/
    );
    expect(() => compareReports([live, { ...next, views: [view(1), view(NaN)] }])).toThrow(/Invalid live/);
  });

  it('compares cluster storage only when the entire light sequence matches', () => {
    const row = (bytes, digest = 'sequence') =>
      light({ clusterSha256: digest, finalRowsSha256: 'same', replacedClusterBytes: bytes });
    const result = compareReports([row(2048), row(0)]);
    expect(result.results.find((entry) => entry.metric === 'replacedClusterBytes')).toMatchObject({
      before: 2048,
      after: 0,
      percent: -100,
    });
    expect(() => compareReports([row(0), row(0, 'stale words during edit')])).toThrow('differs for camera');
    expect(() =>
      compareReports([
        row(0),
        light({ clusterSha256: 'sequence', finalRowsSha256: 'other', replacedClusterBytes: 0 }),
      ])
    ).toThrow('differs for camera');
    expect(() => compareReports([row(0), light({ finalRowsSha256: 'same' })])).toThrow();
    expect(() => compareReports([row(0), row(undefined)])).toThrow(/Mixed profiled/);
    for (const bytes of [NaN, -1, 2.5, '8'])
      expect(() => compareReports([row(0), row(bytes)])).toThrow(/cluster/i);
  });

  it('compares cluster memory and texture writes only for matching lists in every sample', () => {
    const row = (change = {}) =>
      light({
        clusterMasksSha256: 'a'.repeat(64),
        activeClusterBytes: 2048,
        heldFrameRowsBytes: 4096,
        frameRowWrites: 4,
        ...change,
      });
    const smaller = row({ activeClusterBytes: 1024, heldFrameRowsBytes: 2048, frameRowWrites: 0 });
    const { results } = compareReports([row(), smaller]);
    expect(results.find((m) => m.metric === 'activeClusterBytes')?.percent).toBe(-50);
    expect(results.find((m) => m.metric === 'heldFrameRowsBytes')?.percent).toBe(-50);
    expect(results.find((m) => m.metric === 'frameRowWrites')?.percent).toBe(-100);
    expect(() => compareReports([row(), row({ clusterMasksSha256: 'b'.repeat(64) })])).toThrow(
      'differs for camera'
    );
    for (const change of [
      { activeClusterBytes: 0 },
      { heldFrameRowsBytes: 1024 },
      { frameRowWrites: -1 },
      { clusterMasksSha256: undefined },
    ])
      expect(() => compareReports([row(), row(change)])).toThrow(/cluster/i);
  });

  it('pairs sampled allocation counts only when both sides measured the case', () => {
    const allocated = (bytesPerBatch) => light({ allocations: { bytesPerBatch } });
    const result = compareReports([allocated(1024), allocated(256)]);
    expect(result.results.find((row) => row.metric === 'bytesPerBatch')).toMatchObject({
      before: 1024,
      after: 256,
      percent: -75,
    });
    expect(() => compareReports([light(), allocated(0)])).toThrow(/Mixed profiled/);
    expect(() => compareReports([allocated(0), light()])).toThrow(/Mixed profiled/);
    for (const value of [NaN, -1, '16', undefined]) {
      expect(() => compareReports([allocated(1), allocated(value)])).toThrow(/allocation/);
    }
  });

  it('pairs cases by name and takes the median per statistic across runs, retaining stalls', () => {
    const revised = light({ ms: [2, 6] });
    revised.results.reverse();
    const data = compareReports([
      light(),
      revised,
      light({ ms: [10, 24] }),
      light({ ms: [2, 1000] }),
      light(),
      revised,
    ]);
    expect(data.pairs).toBe(3);
    expect(data.results[0]).toMatchObject({
      label: 'camera',
      metric: 'medianMs',
      before: 4,
      after: 2,
      percent: -50,
    });
    expect(data.results.find((row) => row.label === 'camera' && row.metric === 'maxMs')).toMatchObject({
      before: 8,
      after: 6,
      series: [8, 6, 24, 1000, 8, 6],
    });
  });

  it('reports no percentage when the control time is zero', () => {
    expect(compareReports([light({ ms: [0, 0] }), light()]).results[0].percent).toBeNull();
  });

  it('distinguishes the median change within pairs from comparing the two medians', () => {
    const run = (t) => light({ ms: [t, t] });
    const result = compareReports([run(8), run(6), run(1), run(20), run(10), run(7)]);
    expect(result.results[0]).toMatchObject({
      before: 8,
      after: 7,
      paired: { lower: 2, equal: 0, higher: 1, medianDelta: -2 },
    });
    expect(result.results.find((r) => r.label === 'light').paired).toEqual({
      lower: 0,
      equal: 3,
      higher: 0,
      medianDelta: 0,
    });
  });

  it('compares V8 pauses within profiled shader runs only', () => {
    const profiled = shader({ collections: [[{ ms: 3 }, { ms: 1 }], []] });
    const quiet = shader({ collections: [[], []] });
    expect(compareReports([profiled, quiet]).results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: 'gcTotalMs', before: 4, after: 0 }),
        expect.objectContaining({ metric: 'gcLongestMs', before: 3, after: 0 }),
      ])
    );
    expect(() => compareReports([profiled, shader()])).toThrow('Mixed profiled');
    expect(() => compareReports([profiled, shader({ collections: [[{ ms: -1 }], []] })])).toThrow('GC time');
    expect(() => compareReports([profiled, shader({ collections: [[]] })])).toThrow('GC samples');
  });

  it('checks every generated template program and the template inputs', () => {
    const input = {
      ...setup,
      file: 'sky.glsl',
      defines: '',
      programs: [{ sha256: 'a' }, { sha256: 'b' }],
      times: { emit: { ms: [1, 2] } },
    };
    const other = structuredClone(input);
    expect(() => compareReports([input, { ...other, programs: [] }])).toThrow('template output');
    expect(compareReports([input, other]).results[0].label).toBe('emit');
    expect(() => compareReports([input, { ...other, defines: 'USE_HALF' }])).toThrow('workload');
    other.programs[1].sha256 = 'c';
    expect(() => compareReports([input, other])).toThrow('differs for emit');
  });

  it('allows a change in allocation counts or sharing only when outputs match', () => {
    expect(compareReports([shader({ treesPerBatch: 16 }), shader({ treesPerBatch: 1 })]).pairs).toBe(1);
    expect(() => compareReports([shader(), shader({ defaultsSha256: 'other' })])).toThrow(
      'differs for material'
    );
    expect(() => compareReports([light(), light({ checksum: 9 })])).toThrow('differs for camera');
    expect(() => compareReports([light(), light({ cameraSha256: 'other' })])).toThrow('differs for camera');
    expect(() => compareReports([light({ casterSha256: 'left' }), light({ casterSha256: 'right' })])).toThrow(
      'differs for camera'
    );
    expect(() => compareReports([light(), light({ name: 'renamed' })])).toThrow('differs for camera');
  });

  it('rejects incomplete runs, duplicate cases, different CPUs and invalid timings', () => {
    expect(() => compareReports([])).toThrow('pairs');
    expect(() => compareReports([light()])).toThrow('pairs');
    expect(() => compareReports([light(), { ...light(), cpu: 'other' }])).toThrow('environment');
    expect(() => compareReports([light(), { ...light(), samples: 0 }])).toThrow('CPU reports');
    expect(() => compareReports([light(), { ...light(), results: [] }])).toThrow('No measurements');
    expect(() => compareReports([light(), { ...light(), results: [camera] }])).toThrow('different cases');
    expect(() => compareReports([light(), { ...setup, results: [{}] }])).toThrow('light checksum');
    expect(() => compareReports([light(), light({ name: 'light' })])).toThrow('Duplicate');
    expect(() => compareReports([light(), light({ ms: [1] })])).toThrow('samples');
    expect(() => compareReports([light(), light({ ms: [-1, 2] })])).toThrow('samples');
    expect(() => compareReports([light(), light({ ms: [1, null] })])).toThrow('samples');
  });
});
