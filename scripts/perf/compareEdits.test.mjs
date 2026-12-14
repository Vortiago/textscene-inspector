import { describe, expect, it } from 'vitest';
import { compareReports } from './compare.mjs';

const sha = (n) => String(n).repeat(64);
const save = (ms = 12) => ({
  label: 'shader-edit',
  width: 600,
  height: 400,
  captureState: 'ready',
  changed: true,
  stable: true,
  freshDiffPixels: 0,
  sha256: { before: sha(1), contents: sha(2), after: sha(3) },
  timing: {
    writeMs: 0.5,
    writeToMessage: { minMs: 19, maxMs: 21 },
    messageToReadyMs: ms,
    writeToReady: { minMs: 19 + ms, maxMs: 21 + ms },
    sceneUpdates: 0,
    resourceUpdates: 2,
    updatesWhileLoading: 1,
    updateSpanMs: 2,
    updatedFiles: 1,
    resourceRequests: 3,
    requestedFiles: 2,
    changedFileRequests: 2,
  },
});
const report = (...edits) => ({
  cpu: 'test',
  node: 'v24',
  browser: 'Chrome/150',
  vscodeBuild: 'vscode-linux-x64-1.150.0',
  passed: true,
  bundleSha256: sha(4),
  edits,
});

describe('VS Code disk edits in perf:compare', () => {
  it('compares both bounds, readiness and requests separately across webview builds', () => {
    const next = report(save(6));
    next.bundleSha256 = sha(5);
    next.edits[0].timing.changedFileRequests = 1;
    const { results, coverage } = compareReports([report(save()), next]);
    expect(coverage).toEqual([{ bundleSha256: sha(4) }, { bundleSha256: sha(5) }]);
    const metric = (name) => results.find((r) => r.metric === name)?.series;
    expect(metric('writeToMessageMinMs')).toEqual([19, 19]);
    expect(metric('messageToReadyMs')).toEqual([12, 6]);
    expect(metric('writeToReadyMinMs')).toEqual([31, 25]);
    expect(metric('writeToReadyMaxMs')).toEqual([33, 27]);
    expect(metric('resourceUpdates')).toEqual([2, 2]);
    expect(metric('updatesWhileLoading')).toEqual([1, 1]);
    expect(metric('updateSpanMs')).toEqual([2, 2]);
    expect(metric('changedFileRequests')).toEqual([2, 1]);
  });

  it('uses the last actual write offset for consecutive edits, including overlapping bounds', () => {
    const trace = (offsets) => {
      const step = save();
      step.timing.writeOffsetsMs = offsets;
      return report(step);
    };
    const a = trace([0, 15]);
    const { results } = compareReports([a, trace([0, 32])]);
    const series = (name) => results.find((row) => row.metric === name).series;
    expect(series('writeSpanMs')).toEqual([15, 32]);
    expect(series('lastWriteToReadyMinMs')).toEqual([16, 0]);
    expect(series('lastWriteToReadyMaxMs')).toEqual([18, 1]);
    expect(() => compareReports([a, trace([0, 0, 15])])).toThrow(/workload/);
    expect(() => compareReports([a, report(save())])).toThrow(/workload/);
    for (const offsets of [null, [0], [1, 1], [0, -1], [0, 15, 5], [0, NaN], [0, 34]]) {
      expect(() => compareReports([a, trace(offsets)])).toThrow(/consecutive write/);
    }
  });

  it('keeps a file removal without a fresh comparison distinct from a save', () => {
    const missing = save();
    missing.label = 'include-missing';
    missing.sha256.contents = null;
    missing.freshDiffPixels = null;
    const run = report(save(), missing);
    expect(compareReports([run, run]).pairs).toBe(1);
    expect(() => compareReports([run, report(missing, save())])).toThrow(/workload/);
    expect(() => compareReports([run, report(save(), save())])).toThrow(/duplicate/);
  });

  it.each(['browser', 'cpu', 'node', 'vscodeBuild'])('checks the same %s', (key) => {
    expect(() => compareReports([report(save()), { ...report(save()), [key]: 'other' }])).toThrow(
      /environment/
    );
  });

  it('tracks host-only changes and refuses different builds within either side of a comparison', () => {
    const before = { ...report(save()), extensionSha256: sha(6) };
    const after = { ...before, extensionSha256: sha(7) };
    const { coverage } = compareReports([before, after, before, after]);
    expect(coverage.map((run) => run.extensionSha256)).toEqual([sha(6), sha(7), sha(6), sha(7)]);
    expect(() => compareReports([before, after, after, after])).toThrow(/Report 3.*build/);
    const other = { ...after, bundleSha256: sha(8) };
    expect(() => compareReports([before, after, before, other])).toThrow(/Report 4.*build/);
    expect(() => compareReports([before, { ...after, extensionSha256: '' }])).toThrow(/Invalid VS Code/);
  });

  it('requires the same staged project, scene and edit targets for local replays', () => {
    const live = { ...report(save()), replaySha256: sha(6) };
    expect(compareReports([live, live]).pairs).toBe(1);
    expect(() => compareReports([live, report(save())])).toThrow(/workload/);
    expect(() => compareReports([live, { ...live, replaySha256: sha(7) }])).toThrow(/workload/);
    expect(() => compareReports([{ ...live, replaySha256: '' }, live])).toThrow(/Invalid VS Code/);
  });

  it.each(['before', 'contents', 'after'])('checks the %s digest', (key) => {
    const edit = save();
    edit.sha256[key] = sha(6);
    expect(() => compareReports([report(save()), report(edit)])).toThrow(/differs for shader-edit/);
  });

  it.each([
    (r) => (r.passed = false),
    (r) => (r.edits = []),
    (r) => (r.edits[0].stable = false),
    (r) => (r.edits[0].freshDiffPixels = 12),
    (r) => (r.edits[0].timing = null),
    (r) => (r.edits[0].timing.messageToReadyMs = null),
    (r) => (r.edits[0].timing.writeToMessage.minMs = 22),
    (r) => (r.edits[0].timing.changedFileRequests = 4),
    (r) => (r.edits[0].timing.updatesWhileLoading = 3),
    (r) => (r.edits[0].timing.updateSpanMs = 13),
    (r) => (r.edits[0].timing.resourceUpdates = 0),
    (r) => (r.edits[0].sha256.after = sha(1)),
  ])('refuses incomplete or inconsistent measurements (%#)', (breakReport) => {
    const run = report(save());
    breakReport(run);
    expect(() => compareReports([run, run])).toThrow(/Invalid VS Code/);
  });
});
