import { hash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureEditorBuild, REQUIRED_BUILD_OUTPUTS, writeDiskEdit } from '../vscode/driveScene.mjs';
import { checkEdit, GateResults } from '../vscode/editChecks.mjs';
import { replayEdits } from './edits.mjs';

const file = 'textures/ink.png';
const edits = [
  { label: 'recolour', file, from: 'blue.png' },
  { label: 'move', file: 'sample.tscn', from: 'moved.tscn' },
  { label: 'restore', file, from: 'original/' + file },
];

let root;
let project;
let manifest;
let output;

function plan(changes = edits, scene = 'sample.tscn') {
  writeFileSync(manifest, JSON.stringify({ project: 'original', scene, edits: changes }));
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'edits-test-'));
  project = path.join(root, 'original');
  manifest = path.join(root, 'plan.json');
  output = path.join(root, 'results');
  mkdirSync(path.join(project, 'textures'), { recursive: true });
  writeFileSync(path.join(project, 'sample.tscn'), 'A');
  writeFileSync(path.join(project, file), Buffer.from([1, 0, 255]));
  writeFileSync(path.join(root, 'blue.png'), Buffer.from([2, 0, 254]));
  writeFileSync(path.join(root, 'moved.tscn'), 'B');
  for (const file of REQUIRED_BUILD_OUTPUTS) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), file);
  }
  plan();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function player() {
  const draws = [];
  const drive = vi.fn(({ workspace, scene, outDir, edit }) => {
    mkdirSync(outDir);
    function picture(name) {
      const ink = readFileSync(path.join(workspace, file))[0];
      const position = readFileSync(scene, 'utf8');
      draws.push(position + ink);
      const image = new PNG({ width: 1, height: 1 });
      image.data.set([ink, position.charCodeAt(0), 0, 255]);
      const canvasPath = path.join(outDir, name + '.png');
      writeFileSync(canvasPath, PNG.sync.write(image));
      return { canvasPath, captureState: 'ready', canvasReadback: { width: 1, height: 1 } };
    }
    const initial = picture('before');
    const saved = edit?.map(({ file: target, contents }, i) => {
      writeFileSync(target, contents);
      return {
        ...picture('saved-' + i),
        stable: true,
        changed: true,
        sha256: { contents: hash('sha256', contents) },
        timing: { messageToReadyMs: 5 },
      };
    });
    return {
      ...initial,
      edits: saved,
      browser: 'Chrome',
      sizedCanvas: true,
      canvasStable: true,
      openedVia: 'command',
      webview: { cspViolations: [], consoleErrors: [], offendingHosts: [], failedRequests: [] },
    };
  });
  const run = (extra = {}) =>
    replayEdits({
      manifest,
      output,
      port: 9500,
      binary: '/example/build/code',
      drive,
      build: captureEditorBuild(root),
      ...extra,
    });
  return { run, drive, draws };
}

describe('a saved edit replay', () => {
  it('opens one live preview and each cumulative fresh state without writing to the source project', async () => {
    const { run, drive, draws } = player();
    const result = await run();
    expect(result.passed).toBe(true);
    expect(result.extensionSha256).toBe(hash('sha256', 'dist/extension.js'));
    expect(result.bundleSha256).toBe(hash('sha256', 'dist/webview/webview.js'));
    expect(result.edits.map((e) => [e.label, e.freshDiffPixels])).toEqual(edits.map((e) => [e.label, 0]));
    expect(draws).toEqual(['A1', 'A2', 'B2', 'B1', 'A2', 'B2', 'B1']);
    expect(drive.mock.calls.map(([args]) => args.port)).toEqual([9500, 9501, 9502, 9503]);
    expect(readFileSync(path.join(project, 'sample.tscn'), 'utf8')).toBe('A');
    expect(readFileSync(path.join(project, file))).toEqual(Buffer.from([1, 0, 255]));
    expect(existsSync(drive.mock.calls[0][0].workspace)).toBe(false);
    expect(JSON.parse(readFileSync(path.join(output, 'edits.json'), 'utf8'))).toEqual(result);
  });

  it('hashes the same original files in different scratch folders and notices other project changes', async () => {
    const { run } = player();
    const initial = await run();
    expect((await run({ output: output + '2' })).replaySha256).toBe(initial.replaySha256);
    writeFileSync(path.join(project, 'project.godot'), 'config_version=5');
    expect((await run({ output: output + '3' })).replaySha256).not.toBe(initial.replaySha256);
  });

  it('keeps each earlier save in order and records its bytes and requested gap in the replay hash', async () => {
    const { run, drive } = player();
    const before = [{ from: 'moved.tscn' }, { from: 'original/' + file, waitMs: 25 }];
    plan([{ ...edits[0], before }]);
    const first = await run();
    expect(drive.mock.calls[0][0].edit[0].before).toEqual([
      { contents: Buffer.from('B'), waitMs: 0 },
      { contents: Buffer.from([1, 0, 255]), waitMs: 25 },
    ]);
    expect((await run({ output: output + '2' })).replaySha256).toBe(first.replaySha256);
    before[1].waitMs = 10;
    plan([{ ...edits[0], before }]);
    const shifted = await run({ output: output + '3' });
    expect(shifted.replaySha256).not.toBe(first.replaySha256);
    writeFileSync(path.join(root, 'moved.tscn'), 'C');
    expect((await run({ output: output + '4' })).replaySha256).not.toBe(shifted.replaySha256);
  });

  it.each(
    [null, 'file', [null], [{}], ...[-1, 0.1, 2 ** 31].map((waitMs) => [{ from: 'blue.png', waitMs }])].map(
      (before) => ({ before })
    )
  )('rejects invalid sequences before opening the editor, case %#', async ({ before }) => {
    const { run, drive } = player();
    plan([{ ...edits[0], before }]);
    await expect(run()).rejects.toThrow(/list of writes|preceding save/);
    expect(drive).not.toHaveBeenCalled();
  });

  it('refuses duplicate labels, non-project targets, links and existing output before a launch', async () => {
    const { run, drive } = player();
    plan([edits[0], edits[0]]);
    await expect(run()).rejects.toThrow(/distinct/);
    plan([{ ...edits[0], file: '../other.png' }]);
    await expect(run()).rejects.toThrow(/staged project/);
    plan(edits, '../scene.tscn');
    await expect(run()).rejects.toThrow(/staged project/);
    plan();
    await expect(run({ output: path.join(project, 'results') })).rejects.toThrow(/separate/);
    mkdirSync(output);
    await expect(run()).rejects.toThrow(/EEXIST/);
    symlinkSync(path.join(root, 'blue.png'), path.join(project, 'linked.png'));
    await expect(run()).rejects.toThrow(/regular files/);
    expect(drive).not.toHaveBeenCalled();
  });

  it('leaves a failing report if a supposedly stable save differs from a fresh render', async () => {
    const { run, drive } = player();
    const stale = (args) => {
      const report = drive(args);
      if (args.edit) report.edits[1].canvasPath = report.canvasPath;
      return report;
    };
    await expect(run({ drive: stale })).rejects.toThrow(/differs from a cold render/);
    const report = JSON.parse(readFileSync(path.join(output, 'edits.json'), 'utf8'));
    expect(report.passed).toBe(false);
    expect(report.edits[1].freshDiffPixels).toBe(1);
  });

  it.each(REQUIRED_BUILD_OUTPUTS)('checks that every launch used the same %s', async (file) => {
    const { run, drive } = player();
    const rebuild = (args) => {
      const result = drive(args);
      if (!args.edit) writeFileSync(path.join(root, file), 'rebuilt');
      return result;
    };
    await expect(run({ drive: rebuild })).rejects.toThrow(/bundle changed/);
  });

  it('cleans up a partial replay if the editor throws', async () => {
    const { run } = player();
    let scratch;
    await expect(
      run({
        drive: ({ workspace }) => {
          scratch = workspace;
          throw new Error('launch failed');
        },
      })
    ).rejects.toThrow(/launch failed/);
    expect(existsSync(scratch)).toBe(false);
    expect(existsSync(project)).toBe(true);
  });
});

describe('consecutive disk writes', () => {
  it('can read the intermediate files while the driver waits for each next write', async () => {
    vi.useFakeTimers();
    try {
      const target = path.join(project, file);
      const before = [
        { contents: Buffer.from([2]), waitMs: 25 },
        { contents: Buffer.from([3]), waitMs: 5 },
      ];
      const pending = writeDiskEdit({ file: target, contents: Buffer.from([4]), before });
      expect(readFileSync(target)).toEqual(Buffer.from([2]));
      await vi.advanceTimersByTimeAsync(25);
      expect(readFileSync(target)).toEqual(Buffer.from([3]));
      await vi.advanceTimersByTimeAsync(5);
      expect(await pending).toMatchObject({ writeMs: 0, writeOffsetsMs: [0, 25, 30] });
      expect(readFileSync(target)).toEqual(Buffer.from([4]));
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports a single removal and propagates a failed write', async () => {
    const target = path.join(project, file);
    const timing = await writeDiskEdit({ file: target, contents: null });
    expect(timing.writeOffsetsMs).toBeUndefined();
    expect(existsSync(target)).toBe(false);
    await expect(writeDiskEdit({ file: project, contents: 'x' })).rejects.toThrow();
  });

  it('rejects an early ready signal even when the image changed', () => {
    const gate = new GateResults();
    const edit = { changed: true, stable: true, captureState: 'ready' };
    const timing = { writeOffsetsMs: [0, 75], writeToReady: { maxMs: 80 }, messageToReadyMs: 8 };
    checkEdit(gate, 'current', { ...edit, timing });
    expect(gate.ok).toBe(true);
    checkEdit(gate, 'stale', { ...edit, timing: { ...timing, writeToReady: { maxMs: 45 } } });
    expect(gate.failures).toEqual(['[stale] the preview never reported ready after the last write']);
  });
});
