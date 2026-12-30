/**
 * Tests the capture layer's pure decisions and the preview group's teardown. The browser needs a
 * real Chromium (`pnpm test:visual`). `settleCanvas` decides which frame every measurement uses, and
 * both its failures are silent: a frame taken before the picture stopped moving, and one taken at
 * a different simulated instant from the Godot reference.
 */
import { describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import {
  CANVAS_2D_CAPTURE,
  EDITOR_POSE_STORAGE_PREFIX,
  CANVAS_CAPTURE,
  SHELL_CHROME,
  canvas2DCanvasFor,
  canvas2DViewportFor,
  FIXTURE_LOADING_TESTID,
  PERFORMANCE_TESTIDS,
  LOADING_SCREEN_TESTID,
  SCENE_LOAD_STATUS_TESTID,
  SCENE_LOAD_WAIT_MS,
  SETTLE_SIM_SECONDS,
  SHOW_GIZMOS_STORAGE_KEY,
  SHOW_PERFORMANCE_STORAGE_KEY,
  TEXTURE_WORK_STATUS_TESTID,
  UPDATE_BADGE_TESTID,
  WORKER_DRAWING_SELECTOR,
} from './preview/appContract.mjs';
import {
  isUniformImage,
  openingAfterTimeout,
  waitForOpening,
  sceneStillLoading,
  settleCanvas,
  writeCaptureImage,
} from './preview/capture.mjs';
import { killPreviewGroup, startPreview } from './preview/server.mjs';
import { EventEmitter, once } from 'node:events';
import { bootstrapScript } from '../godot-ref/run.mjs';

// The real spawn, so a test can replace one call without launching `vite preview`.
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});

/** A PNG whose every pixel is the same colour, as a dead GL context reads back. */
function uniformPng(width = 8, height = 8) {
  const png = new PNG({ width, height });
  png.data.fill(0);
  return PNG.sync.write(png);
}

/** The same PNG with a single pixel changed, so it carries ink. */
function inkedPng(width = 8, height = 8) {
  const png = new PNG({ width, height });
  png.data.fill(0);
  png.data[0] = 255;
  return PNG.sync.write(png);
}

const byTestId = (id) => `[data-testid="${id}"]`;

/** A loaded scene's page without a render worker: no status attached and no worker frame counted. */
function loadedPage() {
  return {
    waitForTimeout: async () => {},
    waitForFunction: async () => {},
    evaluate: pageAnswers(() => false),
  };
}

/** Answers a status check, which passes selectors, with `statusCheck`, and a frame count with 0. */
function pageAnswers(statusCheck) {
  return async (_fn, arg) => (Array.isArray(arg) ? statusCheck() : 0);
}

/**
 * A Playwright page and capture target reduced to what `settleCanvas` touches. Each shot is a
 * DevTools `Page.captureScreenshot` on the target's page, so the stub session answers that command
 * with the next of `shots`, base64 as Chromium sends it.
 */
function stubCanvas(shots, { page = loadedPage() } = {}) {
  let i = 0;
  const session = {
    calls: [],
    send: async (method, params) => {
      session.calls.push({ method, params });
      return { data: Buffer.from(shots[Math.min(i++, shots.length - 1)]).toString('base64') };
    },
  };
  const targetPage = { context: () => ({ newCDPSession: async () => session }) };
  // `evaluate` answers what the in-page measurement reads: the viewport box and the scroll.
  const canvas = {
    box: { x: 0, y: 0, width: 8, height: 8 },
    measureOptions: [],
    evaluate: async (_measure, _arg, options) => {
      canvas.measureOptions.push(options);
      return { rect: canvas.box, scroll: { x: 0, y: 0 }, inTopFrame: true };
    },
    page: () => targetPage,
  };
  return { page, canvas, session };
}

/** Playwright's own timeout: an `Error` named `TimeoutError`. */
function timeoutError() {
  const error = new Error('Timeout exceeded');
  error.name = 'TimeoutError';
  return error;
}

describe('settleCanvas', () => {
  it('returns the frame once two consecutive captures are byte-identical', async () => {
    const { page, canvas } = stubCanvas(['ab', 'cd', 'ef', 'ef']);
    const { buffer, reason } = await settleCanvas(page, canvas);
    expect(reason).toBeNull();
    expect(buffer.toString()).toBe('ef');
  });

  it('reports a scene that never stops moving rather than returning a frame', async () => {
    // Every capture differs, so nothing is a measurement, and the harness says so instead of
    // returning the last frame.
    const { page, canvas } = stubCanvas(Array.from({ length: 64 }, (_, n) => String(n)));
    const { buffer, reason } = await settleCanvas(page, canvas);
    expect(buffer).toBeNull();
    expect(reason).toMatch(/never settled/);
  });

  it("passes a per-scene screenshot timeout through, and keeps Playwright's default otherwise", async () => {
    // One SwiftShader frame of the heaviest scenes exceeds Playwright's default
    // action timeout; without the passthrough that reads as a hang, not as slow.
    const { page, canvas } = stubCanvas(['x', 'x']);
    await settleCanvas(page, canvas, { screenshotTimeout: 120000 });
    expect(canvas.measureOptions.at(-1)).toEqual({ timeout: 120000 });

    const bare = stubCanvas(['y', 'y']);
    await settleCanvas(bare.page, bare.canvas);
    expect(bare.canvas.measureOptions.at(-1)).toEqual({ timeout: 30000 });
  });

  it('re-shoots a matching pair whose target resized after the box was measured', async () => {
    // The canvas grows after the first measurement. Every shot through the old box matches the
    // one before it, so only a second measurement shows the pair is a crop.
    const { page, canvas, session } = stubCanvas([]);
    session.send = async (method, params) => {
      session.calls.push({ method, params });
      if (session.calls.length === 1) canvas.box = { x: 0, y: 0, width: 16, height: 8 };
      return { data: Buffer.from(`width ${params.clip.width}`).toString('base64') };
    };
    const { buffer } = await settleCanvas(page, canvas);
    expect(buffer.toString()).toBe('width 16');
  });

  it('takes no shot until the fixture fetch, scene load and texture work statuses have detached', async () => {
    const events = [];
    const page = loadedPage();
    page.waitForFunction = async (_predicate, selectors) => {
      events.push(`wait ${[...selectors].sort().join(' ')}`);
    };
    const { canvas, session } = stubCanvas(['x', 'x'], { page });
    const send = session.send;
    session.send = async (method, params) => {
      events.push('shot');
      return send(method, params);
    };
    await settleCanvas(page, canvas);

    const allStatuses = [
      ...[
        FIXTURE_LOADING_TESTID,
        SCENE_LOAD_STATUS_TESTID,
        LOADING_SCREEN_TESTID,
        TEXTURE_WORK_STATUS_TESTID,
      ].map(byTestId),
      WORKER_DRAWING_SELECTOR,
    ];
    expect(events[0]).toBe(`wait ${allStatuses.sort().join(' ')}`);
    expect(events.slice(1).every((event) => event === 'shot')).toBe(true);
  });

  it('restarts the comparison when a loading status comes back between two shots', async () => {
    // A status returns once after the first shot: 'a' then 'b' spans a texture landing,
    // so neither is compared with a frame from the other side of it.
    let checks = 0;
    const page = loadedPage();
    page.evaluate = pageAnswers(() => checks++ === 0);
    const { canvas } = stubCanvas(['a', 'a', 'b', 'b'], { page });
    const { buffer } = await settleCanvas(page, canvas);
    expect(buffer.toString()).toBe('b');
  });

  it('reports a scene still loading rather than returning a frame (error case)', async () => {
    const page = loadedPage();
    page.waitForFunction = async () => Promise.reject(timeoutError());
    const { canvas, session } = stubCanvas(['x', 'x'], { page });
    const { buffer, reason } = await settleCanvas(page, canvas);
    expect(buffer).toBeNull();
    expect(reason).toMatch(/scene still loading/);
    expect(session.calls).toHaveLength(0);
  });

  it('throws when the loading wait fails for a reason other than its timeout', async () => {
    const page = loadedPage();
    page.waitForFunction = async () => Promise.reject(new Error('Target page has been closed'));
    const { canvas } = stubCanvas(['x', 'x'], { page });
    await expect(settleCanvas(page, canvas)).rejects.toThrow(/scene to load.*Target page has been closed/);
  });

  it('can leave the texture work and the loading screen out of the wait, for the control that proves it matters', async () => {
    const waited = [];
    const page = loadedPage();
    page.waitForFunction = async (_predicate, selectors) => waited.push(...selectors);
    const { canvas } = stubCanvas(['x', 'x'], { page });
    const { reason } = await settleCanvas(page, canvas, { waitForTextureWork: false });
    expect(reason).toBeNull();
    expect(new Set(waited)).toEqual(
      new Set([FIXTURE_LOADING_TESTID, SCENE_LOAD_STATUS_TESTID].map(byTestId))
    );
  });

  /**
   * Two byte-identical frames prove the picture stopped moving, not where a clock stands, so this
   * side honours only a settle of zero. A non-zero one would sample the load instant while the
   * reference sampled a later one, a mismatch neither image shows.
   */
  it('refuses a non-zero settle instead of converging and calling it that instant', async () => {
    const { page, canvas } = stubCanvas(['x', 'x']);
    await expect(settleCanvas(page, canvas, { simSeconds: 0.5 })).rejects.toThrow(
      /cannot reach it|no global clock/
    );
  });
});

describe('openingAfterTimeout', () => {
  const screen = byTestId(LOADING_SCREEN_TESTID);
  const stillOpening = (elapsedMs, idleMs) => openingAfterTimeout(elapsedMs, { attached: [screen], idleMs });

  it('accepts a load that finished between the timeout and the status snapshot', () => {
    expect(openingAfterTimeout(SCENE_LOAD_WAIT_MS, { attached: [], idleMs: null })).toEqual({
      timeout: 0,
      reason: null,
    });
  });

  it('keeps the opening alive for the remaining wait since real work finished', () => {
    // A single core drew the last new program before the deadline at 130,945 ms.
    expect(stillOpening(180_000, 180_000 - 130_945)).toEqual({ timeout: 130_945, reason: null });
    expect(stillOpening(220_000, 120_000)).toEqual({ timeout: 60_000, reason: null });
  });

  it.each([null, NaN, -1, SCENE_LOAD_WAIT_MS, SCENE_LOAD_WAIT_MS + 1])(
    'ends a stalled load when the last progress age is %s',
    (idle) => {
      const { timeout, reason } = stillOpening(SCENE_LOAD_WAIT_MS, idle);
      expect(timeout).toBe(0);
      expect(reason).toContain(screen);
    }
  );

  it('extends the wait after the first settled frame only while the worker alone remains busy', () => {
    const drawing = [WORKER_DRAWING_SELECTOR];
    const capture = (attached, hasSettled) =>
      openingAfterTimeout(SCENE_LOAD_WAIT_MS, { attached, hasSettled, idleMs: 15_000 });
    expect(capture(drawing, true)).toEqual({ timeout: SCENE_LOAD_WAIT_MS - 15_000, reason: null });
    expect(capture(drawing, false).timeout).toBe(0);
    expect(
      openingAfterTimeout(SCENE_LOAD_WAIT_MS, {
        attached: drawing,
        idleMs: SCENE_LOAD_WAIT_MS,
        hasSettled: true,
      }).timeout
    ).toBe(0);
    expect(capture([screen], true).timeout).toBe(0);
    expect(capture([...drawing, byTestId(TEXTURE_WORK_STATUS_TESTID)], true).timeout).toBe(0);
    const stalled = openingAfterTimeout(2 * SCENE_LOAD_WAIT_MS, {
      attached: drawing,
      idleMs: 1,
      hasSettled: true,
    });
    expect(stalled.timeout).toBe(0);
    expect(stalled.reason).toContain(WORKER_DRAWING_SELECTOR);
  });

  it('bounds a scene that builds new programs forever', () => {
    expect(stillOpening(359_900, 10).timeout).toBe(100);
    expect(stillOpening(360_000, 0).timeout).toBe(0);
  });

  it('bounds a slow opening by the last drop in the number of frames left', () => {
    const scene = { attached: [screen], idleMs: 50, frameIdleMs: 10_000 };
    expect(openingAfterTimeout(360_000, scene)).toEqual({ timeout: 170_000, reason: null });
    expect(openingAfterTimeout(400_000, { ...scene, frameIdleMs: 179_999 }).timeout).toBe(1);
    expect(openingAfterTimeout(400_000, { ...scene, frameIdleMs: 180_000 }).timeout).toBe(0);
    expect(openingAfterTimeout(539_999, scene).timeout).toBe(1);
    expect(openingAfterTimeout(540_000, scene).timeout).toBe(0);
    expect(openingAfterTimeout(360_000, { ...scene, idleMs: 180_000 }).timeout).toBe(0);
    expect(openingAfterTimeout(360_000, { ...scene, attached: [WORKER_DRAWING_SELECTOR] }).timeout).toBe(0);
  });

  it('lets the last frame finish within one interval from the drop to one', () => {
    const scene = { attached: [screen], idleMs: 0, fewestFrames: 1 };
    const remaining = (elapsed, lastDrop, state = scene) =>
      openingAfterTimeout(elapsed, { ...state, frameIdleMs: elapsed - lastDrop }).timeout;
    // A probe capture reached its last frame before the limit, with no new programs left to draw.
    expect(remaining(540_000, 470_000)).toBe(110_000);
    expect(remaining(649_999, 470_000)).toBe(1);
    expect(remaining(650_000, 470_000)).toBe(0);
    expect(remaining(540_000, 470_000, { ...scene, fewestFrames: 2 })).toBe(0);
    expect(remaining(539_999, 539_999)).toBe(180_000);
    expect(remaining(719_998, 539_999)).toBe(1);
    expect(remaining(540_000, 540_000)).toBe(0);
    expect(remaining(540_001, 540_001)).toBe(0);
    expect(remaining(719_999, 539_999)).toBe(0);

    const settling = { ...scene, attached: [WORKER_DRAWING_SELECTOR], hasSettled: true };
    expect(remaining(640_000, 470_000, settling)).toBe(10_000);
    expect(remaining(650_000, 470_000, settling)).toBe(0);
    expect(remaining(540_000, 470_000, { ...scene, attached: [WORKER_DRAWING_SELECTOR] })).toBe(0);
    expect(remaining(540_000, 470_000, { ...scene, idleMs: 180_000 })).toBe(0);
  });

  it.each([null, undefined, -1, NaN, Infinity])(
    'ignores an invalid age of the last frame step, %s',
    (frameIdleMs) => {
      const result = openingAfterTimeout(360_000, { attached: [screen], idleMs: 0, frameIdleMs });
      expect(result.timeout).toBe(0);
      expect(result.reason).toContain(screen);
    }
  );

  it('lets a fixed sequence of captures finish after the program count stops changing', async () => {
    const reports = [
      { elapsed: 180_000, idleMs: 60_000, frameIdleMs: null },
      { elapsed: 300_000, idleMs: 20_000, frameIdleMs: 20_000 },
      { elapsed: 460_000, idleMs: 30_000, frameIdleMs: 40_000 },
    ];
    const waits = [];
    const reason = await waitForOpening((timeout) => {
      waits.push(timeout);
      const state = reports.shift();
      return state && { ...state, attached: [screen], programs: 31 };
    });
    expect(reason).toBeNull();
    expect(waits).toEqual([180_000, 120_000, 160_000, 80_000]);
  });

  it('keeps waiting after genuine progress and reports the stall if the worker then stops', async () => {
    const reports = [
      { elapsed: 180_026, idleMs: 65_497, attached: [screen] },
      { elapsed: 294_529, idleMs: 180_000, attached: [screen] },
    ];
    const waits = [];
    const failure = await waitForOpening((timeout) => {
      waits.push(timeout);
      return reports.shift();
    });
    expect(waits).toEqual([SCENE_LOAD_WAIT_MS, 114_503]);
    expect(failure).toContain(screen);
  });

  it('accepts a finished opening on the next interval', async () => {
    const reports = [{ elapsed: 180_026, idleMs: 65_497, attached: [screen] }, null];
    expect(await waitForOpening(() => reports.shift())).toBeNull();
    expect(reports).toHaveLength(0);
  });
});

describe('sceneStillLoading', () => {
  it('answers no reason once no loading status is on the page', async () => {
    const page = { waitForFunction: async () => {} };
    expect(await sceneStillLoading(page)).toBeNull();
  });

  it('waits until the fixture fetch, scene load, texture work and worker frame statuses are all gone', async () => {
    const waitForFunction = vi.fn(async () => {});
    await sceneStillLoading({ waitForFunction });
    const [, selectors] = waitForFunction.mock.calls[0];
    expect(new Set(selectors)).toEqual(
      new Set([
        ...[
          FIXTURE_LOADING_TESTID,
          SCENE_LOAD_STATUS_TESTID,
          LOADING_SCREEN_TESTID,
          TEXTURE_WORK_STATUS_TESTID,
        ].map(byTestId),
        WORKER_DRAWING_SELECTOR,
      ])
    );
  });

  it('names a scene still loading once the wait runs out (error case)', async () => {
    const page = { waitForFunction: async () => Promise.reject(timeoutError()) };
    expect(await sceneStillLoading(page)).toMatch(/scene still loading/);
  });

  it('throws when the wait fails for a reason other than its timeout (edge case)', async () => {
    const page = { waitForFunction: async () => Promise.reject(new Error('Target page has been closed')) };
    await expect(sceneStillLoading(page)).rejects.toThrow(/scene to load.*Target page has been closed/);
  });
});

describe('the app ids and keys a harness copies match the app', () => {
  it('match the ids the shell renders', async () => {
    const shell = await import('../../packages/textscene-previewer/src/TscnPreviewShell/statusTestIds.ts');
    expect({
      SCENE_LOAD_STATUS_TESTID,
      LOADING_SCREEN_TESTID,
      TEXTURE_WORK_STATUS_TESTID,
      UPDATE_BADGE_TESTID,
    }).toEqual({
      ...shell,
    });
  });

  it('matches the id the web previewer renders while it fetches the fixture', async () => {
    const web = await import('../../apps/textscene-web/src/fixtureLoadingTestId.ts');
    expect(FIXTURE_LOADING_TESTID).toBe(web.FIXTURE_LOADING_TESTID);
  });

  it('match the Performance overlay ids the work budget check reads', async () => {
    const panel = await import('../../packages/textscene-core/src/r3f/frameProfile/performanceTestIds.ts');
    expect(PERFORMANCE_TESTIDS).toEqual(panel.PERFORMANCE_TESTIDS);
  });

  it('matches the storage key that turns the Gizmos toggle on', async () => {
    const viewport =
      await import('../../packages/textscene-previewer/src/ViewportMode/ViewportModeContext.tsx');
    expect(SHOW_GIZMOS_STORAGE_KEY).toBe(viewport.SHOW_STORAGE_KEYS.gizmos);
  });

  it('matches the storage key that turns the Performance overlay on', async () => {
    const viewport =
      await import('../../packages/textscene-previewer/src/ViewportMode/ViewportModeContext.tsx');
    expect(SHOW_PERFORMANCE_STORAGE_KEY).toBe(viewport.SHOW_STORAGE_KEYS.performance);
  });

  it('matches the start of the key each scene’s editor pose is stored under', async () => {
    const poses = await import('../../packages/textscene-previewer/src/SceneOpening/editorPoses.ts');
    const scene = { project: 'fixtures:', rootScenePath: 'res://level.tscn' };
    expect(poses.editorPoseStorageKey(scene).startsWith(EDITOR_POSE_STORAGE_PREFIX)).toBe(true);
  });
});

/**
 * One settle number for both harnesses. With a second copy each side would stay deterministic
 * while capturing a different moment, and every later comparison would fail to notice.
 */
describe('the settle contract is shared, not duplicated', () => {
  const godotScript = (simSeconds) =>
    bootstrapScript({
      scenePath: 'res://x.tscn',
      previews: true,
      simSeconds,
      camera: null,
      lookAt: null,
      frame: false,
      sceneCamera: false,
      sceneCameraPath: null,
      mode: 'auto',
      out: '/tmp/o.png',
      boundsOut: null,
      modeOut: '/tmp/m.txt',
      fov: 70,
      fovExplicit: false,
      canvas2DSize: { width: 640, height: 360 },
    });

  it('is zero simulated seconds — the only instant the previewer can be asked for', () => {
    expect(SETTLE_SIM_SECONDS).toBe(0);
  });

  it('has the Godot side honour it before the scene exists, not after', async () => {
    // Simulated time cannot be given back, so the pause precedes instantiation. A pause below
    // add_child() still reads as frozen after it has advanced the scene a frame.
    const lines = godotScript(SETTLE_SIM_SECONDS).split('\n');
    const pause = lines.findIndex((l) => l.includes('get_tree().paused = true'));
    const instantiate = lines.findIndex((l) => l.includes('load(SCENE_PATH).instantiate()'));
    expect(pause).toBeGreaterThan(-1);
    expect(instantiate).toBeGreaterThan(pause);
  });

  it('has BOTH sides refuse the same non-zero value rather than each guessing', async () => {
    expect(() => godotScript(0.5)).toThrow(/cannot\s+reach it/);
    const { page, canvas } = stubCanvas(['x', 'x']);
    await expect(settleCanvas(page, canvas, { simSeconds: 0.5 })).rejects.toThrow();
  });

  it('keeps the convergence knobs out of the contract', () => {
    // Godot steps a fixed frame count, and ours captures until two match. Neither number is the
    // contract, so they are not aligned, and the Godot loop is named for what it does.
    expect(godotScript(SETTLE_SIM_SECONDS)).toContain('func _converge(source: Viewport) -> void:');
    expect(godotScript(SETTLE_SIM_SECONDS)).not.toContain('func _settle() -> void:');
  });
});

/**
 * The `detached` preview group can outlive the harness, and Node runs no `finally` on a signal, so
 * an interrupted run would leave a server holding its port. `assertPortFree` detects the leftover,
 * and these pin the prevention.
 */
describe('an interrupted harness does not orphan its preview group', () => {
  /** Runs `body` in a real child node process; returns its stdout and pid. */
  function runHarness(body) {
    const file = join(tmpdir(), `preview-teardown-${process.pid}-${Math.abs(hashOf(body))}.mjs`);
    writeFileSync(file, body);
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    return { child, out: () => out, cleanup: () => rmSync(file, { force: true }) };
  }

  const hashOf = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const until = async (fn, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return fn();
  };

  const exitOf = (child) =>
    new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));

  /**
   * A stand-in for the real spawn: the same `detached` group shape and the teardown `startPreview`
   * registers, with no build. `keepAlive: false` unrefs the group, so the harness ends normally.
   */
  const harness = ({ keepAlive = true } = {}) => `
import { spawn } from 'node:child_process';
import { reapPreviewGroupOnExit } from ${JSON.stringify(
    new URL('./preview/server.mjs', import.meta.url).href
  )};
const proc = spawn('sh', ['-c', 'sleep 120'], { detached: true, stdio: 'ignore' });
reapPreviewGroupOnExit(proc);
console.log(String(proc.pid));
${keepAlive ? 'setTimeout(() => {}, 120000);' : 'proc.unref();'}
`;

  /** Starts the harness and waits for the pid of its preview group. */
  async function startHarness(options) {
    const h = runHarness(harness(options));
    const exited = exitOf(h.child);
    await until(() => h.out().trim().length > 0);
    return { ...h, exited, groupPid: Number(h.out().trim()) };
  }

  // The exit code, not death by the signal: `process.exit` is what runs Playwright's browser close.
  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
  ])('reaps the group and exits with the shell code when the harness gets %s', async (signal, code) => {
    const h = await startHarness();
    expect(alive(h.groupPid)).toBe(true);

    h.child.kill(signal);
    const exit = await h.exited;
    const reaped = await until(() => !alive(h.groupPid));
    h.cleanup();
    expect(exit).toEqual({ code, signal: null });
    expect(reaped).toBe(true);
  });

  it('reaps the group when the harness ends normally', async () => {
    const h = await startHarness({ keepAlive: false });

    const exit = await h.exited;
    const reaped = await until(() => !alive(h.groupPid));
    h.cleanup();
    expect(exit).toEqual({ code: 0, signal: null });
    expect(reaped).toBe(true);
  });

  it('waits until the preview process exits after SIGTERM', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `
      process.once('SIGTERM', () => setTimeout(() => process.exit(0), 50));
      process.send('ready');
      setInterval(() => {}, 10_000);
    `,
      ],
      { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }
    );
    try {
      await once(child, 'message');
      await killPreviewGroup(child);
      expect(child.exitCode).toBe(0);
    } finally {
      child.kill('SIGKILL');
    }
  });

  it('stops Vite by its own pid on Windows', async () => {
    const proc = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null });
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    try {
      Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
      const stopped = killPreviewGroup(proc);
      proc.emit('exit');
      await stopped;
      expect(kill).toHaveBeenCalledWith(4242, 'SIGTERM');
    } finally {
      Object.defineProperty(process, 'platform', platform);
      kill.mockRestore();
    }
  });

  it('is the teardown startPreview registers for the group it spawns', () => {
    const proc = Object.assign(new EventEmitter(), { pid: 4242, exitCode: null, signalCode: null });
    spawn.mockReturnValueOnce(proc);
    const once = vi.spyOn(process, 'once').mockReturnValue(process);
    const on = vi.spyOn(process, 'on').mockReturnValue(process);
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    try {
      startPreview(1);
      const [executable, args] = spawn.mock.lastCall;
      expect(executable).toBe(process.execPath);
      expect(args.some((arg) => arg.endsWith('serve.mjs'))).toBe(true);
      const handlers = Object.fromEntries([...once.mock.calls, ...on.mock.calls]);
      expect(Object.keys(handlers).sort()).toEqual(['SIGHUP', 'SIGINT', 'SIGTERM', 'exit']);
      handlers.exit();
      expect(kill).toHaveBeenCalledWith(-4242, 'SIGKILL');
    } finally {
      proc.emit('exit');
      on.mockRestore();
      once.mockRestore();
      kill.mockRestore();
    }
  });
});

/**
 * `settleCanvas` cannot tell a settled frame from a lost WebGL context, whose reads are
 * byte-identical too. A compare fails on the blank frame, but a write publishes it or makes it the
 * baseline, and nothing fails again. So the guard lives at the write.
 */
describe('a dead GL context cannot be written as a capture', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'capture-write-'));

  it('refuses a fully uniform capture rather than publishing it', () => {
    const out = join(scratch, 'refused.png');
    expect(() => writeCaptureImage(out, uniformPng(), 'unit-thing ours')).toThrow(/uniform/i);
    expect(existsSync(out)).toBe(false);
  });

  it('names what it refused, so the operator knows which image to look at', () => {
    expect(() => writeCaptureImage(join(scratch, 'named.png'), uniformPng(), 'unit-thing ours')).toThrow(
      /unit-thing ours/
    );
  });

  it('writes a capture that carries ink, byte for byte', () => {
    const out = join(scratch, 'written.png');
    const buffer = inkedPng();
    writeCaptureImage(out, buffer, 'unit-thing ours');
    expect(readFileSync(out).equals(buffer)).toBe(true);
  });

  it('leaves a file with the same pixels alone, whose bytes another encoder wrote', () => {
    const out = join(scratch, 'kept.png');
    const committed = PNG.sync.write(PNG.sync.read(inkedPng()), { deflateLevel: 0 });
    writeFileSync(out, committed);
    writeCaptureImage(out, inkedPng(), 'unit-thing ours');
    expect(readFileSync(out).equals(committed)).toBe(true);
  });

  it('replaces a file whose capture moved one channel by one step, or changed size', () => {
    const out = join(scratch, 'moved.png');
    const moved = PNG.sync.read(inkedPng());
    moved.data[1] += 1;
    for (const buffer of [PNG.sync.write(moved), inkedPng(64, 64)]) {
      writeFileSync(out, inkedPng());
      writeCaptureImage(out, buffer, 'unit-thing ours');
      expect(readFileSync(out).equals(buffer)).toBe(true);
    }
  });

  it('treats a single differing pixel as ink — the guard is for dead frames, not sparse ones', () => {
    expect(isUniformImage(inkedPng(64, 64))).toBe(false);
    expect(isUniformImage(uniformPng(64, 64))).toBe(true);
  });

  it('calls a one-pixel image uniform, since it can never carry a difference', () => {
    expect(isUniformImage(uniformPng(1, 1))).toBe(true);
  });

  it('catches a non-black uniform frame too — a dead context reads back the clear colour', () => {
    const png = new PNG({ width: 8, height: 8 });
    for (let i = 0; i < png.data.length; i += 4) {
      [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]] = [30, 60, 90, 255];
    }
    expect(isUniformImage(PNG.sync.write(png))).toBe(true);
  });
});

describe('canvas2DViewportFor', () => {
  /**
   * The stage lays a project's `display/window/size/viewport_*` rect out at 1:1, so a rect larger
   * than the default window hangs past the edge and `findCanvas2DFrame` rejects the capture.
   * 1280x720 misses by five pixels.
   */
  it('grows the window so a frame larger than the default still fits the stage', () => {
    const viewport = canvas2DViewportFor({ width: 1280, height: 720 });
    expect(viewport.width - SHELL_CHROME.width).toBeGreaterThanOrEqual(1280);
    expect(viewport.height - SHELL_CHROME.height).toBeGreaterThanOrEqual(720);
  });

  /**
   * Existing 2D goldens were captured through the default window. Widening it
   * for every scene would relayout the stage under them, so a frame that
   * already fits must keep the exact window they were shot in.
   */
  it('keeps the default window for a frame that already fits', () => {
    expect(canvas2DViewportFor(CANVAS_2D_CAPTURE)).toEqual(CANVAS_2D_CAPTURE.viewport);
    expect(canvas2DViewportFor(null)).toEqual(CANVAS_2D_CAPTURE.viewport);
  });
});

describe('canvas2DCanvasFor', () => {
  it("is the default stage's 1275 by 856 with no frame", () => {
    expect(canvas2DCanvasFor(null)).toEqual({ width: 1275, height: 856 });
  });

  it('keeps the default stage for a frame smaller than it', () => {
    expect(canvas2DCanvasFor({ width: 640, height: 480 })).toEqual({ width: 1275, height: 856 });
  });

  it('rounds a fractional frame up to whole pixels', () => {
    expect(canvas2DCanvasFor({ width: 1400.5, height: 900.25 })).toEqual({ width: 1401, height: 901 });
  });
});

describe('the 3D canvas size', () => {
  // The committed 3D goldens and the Godot probes address this size.
  it('is the 955 by 756 the default window leaves after the shell chrome', () => {
    expect(CANVAS_CAPTURE).toEqual({ width: 955, height: 756 });
  });
});
