import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

function run(calls, duration = 0) {
  const sizes = calls.map(([bytes]) => bytes);
  return {
    fixture: 'image.tscn',
    browser: '159',
    device: { renderer: 'Intel', subpixelBits: 8 },
    viewport: { width: 800, height: 500 },
    canvas: { width: 640, height: 400 },
    sha256: 'a'.repeat(64),
    knownBytes: sizes.reduce((sum, b) => sum + b, 0),
    largestBytes: Math.max(0, ...sizes),
    unknownCalls: 0,
    uploads: calls.map(([bytes, ms], i) => ({ bytes, ms, atMs: i * 100, method: 'texSubImage2D' })),
    textureWork: { longTasks: duration ? [{ startTime: 100, duration }] : [] },
  };
}

describe('texture upload comparison', () => {
  it('uses the web gate window from the first reply through the final detach', () => {
    const before = run([[4, 1]]);
    const after = run([[4, 1]]);
    const status = { statusAttached: [1, 180], statusDetached: [150, 320], replyTimes: [100] };
    Object.assign(before.textureWork, status, {
      longTasks: [
        { startTime: 10, duration: 60 },
        { startTime: 90, duration: 75 },
        { startTime: 165, duration: 51 },
        { startTime: 250, duration: 50 },
        { startTime: 320, duration: 120 },
      ],
    });
    Object.assign(after.textureWork, status, { replyTimes: [180] });
    const result = compareReports([before, after]);
    expect(result.results.slice(-6)).toMatchObject([
      { metric: 'afterReplyMs', before: 220, after: 140 },
      { metric: 'longTasksAfterReply', before: 2, after: 0 },
      { metric: 'longestTaskAfterReplyMs', before: 75, after: 0 },
      { metric: 'afterStatusBytes', before: 0, after: 0 },
      { metric: 'lastUploadAfterReplyMs', before: 0, after: 0 },
      { metric: 'longestTaskAfterStatusMs', before: 120, after: 0 },
    ]);
    after.textureWork.replyTimes = [];
    expect(compareReports([before, after]).results.some((r) => r.metric === 'afterReplyMs')).toBe(false);
    after.textureWork.replyTimes = [-30];
    expect(() => compareReports([before, after])).toThrow(/worker timestamps/);
  });

  it('counts late payloads from the final detach and times the last call through its return', () => {
    const before = run([
      [8, 2],
      [4, 1],
      [16, 75],
      [4, 2],
    ]);
    const after = run([
      [8, 2],
      [4, 1],
      [4, 1],
    ]);
    const status = { statusAttached: [1, 145], statusDetached: [80, 200], replyTimes: [105, 40] };
    Object.assign(before.textureWork, status);
    Object.assign(after.textureWork, status, { statusDetached: [80, 220] });
    const { results } = compareReports([before, after]);
    expect(results.slice(-3)).toMatchObject([
      { metric: 'afterStatusBytes', before: 20, after: 0 },
      { metric: 'lastUploadAfterReplyMs', before: 262, after: 161 },
      { metric: 'longestTaskAfterStatusMs', before: 0, after: 0 },
    ]);
    after.textureWork.statusDetached.pop();
    expect(compareReports([before, after]).results.some((r) => r.metric === 'afterStatusBytes')).toBe(false);
  });

  it('compares reply windows only across probes that observe the same job kinds', () => {
    const legacy = run([[8, 2]]);
    const current = run([[8, 2]]);
    const status = { statusAttached: [1], statusDetached: [180] };
    Object.assign(legacy.textureWork, status, { replyTimes: [120] });
    const one = { sent: 1, sendFailures: 0, replies: 1, errorReplies: 0 };
    const none = { sent: 0, sendFailures: 0, replies: 0, errorReplies: 0 };
    Object.assign(current.textureWork, status, {
      replyTimes: [20, 120],
      jobs: { 'noise-texture-2d': one, 'noise-texture-3d': none, 'occluder-bvh': none, 'padded-atlas': one },
    });
    const same = compareReports([current, current]);
    expect(same.results.find((r) => r.metric === 'afterReplyMs')).toMatchObject({ before: 160, after: 160 });
    for (const pair of [
      [legacy, current],
      [current, legacy],
    ]) {
      const mixed = compareReports(pair);
      expect(mixed.results.some((r) => r.metric === 'afterReplyMs')).toBe(false);
      expect(mixed.results.find((r) => r.metric === 'knownBytes')).toMatchObject({ before: 8, after: 8 });
    }
  });

  it('keeps CPU sampling out of unprofiled comparisons', () => {
    const runA = run([[8, 2]]);
    const sampled = { ...runA, cpuIntervalUs: 1000 };
    expect(() => compareReports([runA, sampled])).toThrow(/different environment/);
    expect(() => compareReports([sampled, { ...sampled, cpuIntervalUs: 500 }])).toThrow(
      /different environment/
    );
  });

  it('separates transfer sizes and call durations from page long tasks', () => {
    const whole = run([[12, 64]], 80);
    const bands = run([
      [4, 2],
      [4, 1],
      [4, 3],
    ]);
    const result = compareReports([whole, bands, whole, bands]);
    const metrics = Object.fromEntries(result.results.map((r) => [r.metric, [r.before, r.after]]));
    expect(metrics).toEqual({
      calls: [1, 3],
      knownBytes: [12, 12],
      largestBytes: [12, 4],
      callTimeMs: [64, 6],
      longestCallMs: [64, 3],
      longTasks: [1, 0],
      longTaskTimeMs: [80, 0],
      longestTaskMs: [80, 0],
    });
    expect(result.sha256).toBe(whole.sha256);
    expect(result.pairs).toBe(2);
  });

  it.each(['fixture', 'browser', 'device', 'canvas', 'viewport', 'sha256'])('rejects changed %s', (field) => {
    const before = run([[4, 2]]);
    const next = {
      ...before,
      [field]: {
        fixture: 'b',
        browser: '160',
        device: { renderer: 'other' },
        canvas: { width: 320, height: 240 },
        viewport: { width: 720, height: 300 },
        sha256: 'b'.repeat(64),
      }[field],
    };
    expect(() => compareReports([before, next])).toThrow(/different|differs/);
  });

  it.each([
    { uploads: undefined },
    { largestBytes: 5 },
    { knownBytes: 1 },
    { uploads: [{ ms: -1, bytes: 4, atMs: 0 }] },
    { unknownCalls: 1 },
    { uploads: [{ bytes: null, ms: 1, atMs: 0 }], knownBytes: 0, largestBytes: 0, unknownCalls: 1 },
    { textureWork: undefined },
    { textureWork: { longTasks: [{ duration: NaN, startTime: 1 }] } },
  ])('rejects incomplete or contradictory samples %o', (changed) => {
    const before = run([[4, 2]]);
    expect(() => compareReports([before, { ...before, ...changed }])).toThrow(
      /Invalid texture upload report 2/
    );
  });
});
