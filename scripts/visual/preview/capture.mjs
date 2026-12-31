/**
 * Opens a fixture and gets one trustworthy frame out of it: the app's own resource chain awaited,
 * the requested scene confirmed, and the canvas proven settled before it is read.
 */

/* global document */ // The loading status predicates run in the browser.

import {
  FIXTURE_LOADING_TESTID,
  LOADING_SCREEN_TESTID,
  NETWORK_IDLE_MS,
  SCENE_LOAD_STATUS_TESTID,
  SCENE_LOAD_WAIT_MS,
  SETTLE_INITIAL_MS,
  SETTLE_INTERVAL_MS,
  SETTLE_MAX_ATTEMPTS,
  SETTLE_SIM_SECONDS,
  TEXTURE_WORK_STATUS_TESTID,
  WORKER_DRAWING_SELECTOR,
} from './appContract.mjs';
import { fixtureUrl } from './fixtureUrl.mjs';
import { fixtureFileUrl } from '../../../apps/textscene-web/src/corpusRoot.ts';
import { pinShaderTimeThroughConsole } from '../sceneWrites.mjs';
import { findCanvas2DFrame } from './viewportProbes.mjs';
import { targetShooter } from './targetShot.mjs';
import { OPENING, workerFrameGate } from './workerFrames.mjs';
import { compareImages } from '../imageDelta.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

/**
 * Navigates to a fixture and waits for the app's own resource chain to go quiet. `load` fires
 * first: a scene fetches its .tscn, then an ArrayMesh .tres, its material and that texture, each
 * found only after the previous one parsed. Otherwise the settle gate accepts two identical
 * frames of the untextured placeholder. A scene that never idles still falls through to the gate.
 */
export async function gotoFixture(page, baseUrl, fixture, onSlow = () => {}, extraParams = {}) {
  await page.goto(fixtureUrl(baseUrl, fixture, extraParams), { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_MS }).catch((err) => {
    // Anything but a timeout, such as a crashed target or a closed page, is a real failure.
    if (err?.name !== 'TimeoutError') throw err;
    onSlow(NETWORK_IDLE_MS);
  });
  assertOpenedFixture(page, fixture);
}

/**
 * Fails when the app did not open the requested fixture. `useFixtureSelection` falls back to the
 * stored or default scene for an unknown `?fixture=`, which suits a shared link but not a
 * measurement. It writes the scene it opened back into the URL, which this reads.
 */
function assertOpenedFixture(page, requested) {
  const opened = new URL(page.url()).searchParams.get('fixture');
  if (opened === requested) return;
  throw new Error(
    `previewer opened "${opened ?? '(none)'}" but "${requested}" was requested — ` +
      'the name must match apps/textscene-web/src/fixtures.ts exactly ' +
      '(run `pnpm generate:fixtures` if the scene is new)'
  );
}

/** Software GL under contention can take over 30 s to first paint; a timeout costs one 'unstable' row. */
export const CANVAS_WAIT_MS = 90000;

/** The single canvas the scene renders into, or a reason there is not exactly one. */
export async function findCanvas(page) {
  const canvases = page.locator('canvas');
  try {
    await canvases.first().waitFor({ timeout: CANVAS_WAIT_MS });
  } catch {
    return { canvas: null, reason: `no canvas appeared within ${CANVAS_WAIT_MS / 1000}s` };
  }
  const count = await canvases.count();
  if (count !== 1) return { canvas: null, reason: `expected exactly 1 canvas, found ${count}` };
  return { canvas: canvases.first(), reason: null };
}

/**
 * Opens `fixture` and finds the element a capture clips to: the start every capture shares. Answers
 * `{ target, reason }`, with a null target and a reason when there is none.
 */
export async function openScene(
  page,
  baseUrl,
  fixture,
  { canvas2D = false, camera, storedDepthRead, renderThread, onSlow, shaderTime } = {}
) {
  const open = () => gotoFixture(page, baseUrl, fixture, onSlow, { camera, storedDepthRead, renderThread });
  if (shaderTime === undefined) await open();
  else await openAtTime(page, new URL(fixtureFileUrl(fixture), baseUrl), shaderTime, open);
  return findCaptureTarget(page, { canvas2D });
}

// In-game particles and one-shot SubViewports can consume their first draw before the scene settles.
async function openAtTime(page, file, shaderTime, open) {
  let pinned;
  const matches = (url) => url.href === file.href;
  const intercept = async (route) => {
    pinned ??= pinShaderTimeThroughConsole(page, shaderTime);
    await pinned.then(
      () => route.fallback(),
      () => route.abort()
    );
  };
  await page.route(matches, intercept);
  try {
    await open();
    if (!pinned) throw new Error(`Missing scene request for ${file.pathname}`);
    await pinned;
  } finally {
    await page.unroute(matches, intercept);
  }
}

/**
 * The element a capture clips to: the 2D comparison frame when the scene opened
 * in the 2D workspace, the scene canvas otherwise. One call so a caller cannot
 * pick the 2D context and then screenshot the 3D element.
 */
export async function findCaptureTarget(page, { canvas2D = false } = {}) {
  if (canvas2D) {
    const { frame, reason } = await findCanvas2DFrame(page);
    return { target: frame, reason };
  }
  const { canvas, reason } = await findCanvas(page);
  return { target: canvas, reason };
}

/** @canonical A capture that must succeed before the next host operation. */
export async function settledFrame(page, target, options) {
  const { buffer, reason } = await settleCanvas(page, target, options);
  if (!buffer) throw new Error(reason);
  return buffer;
}

/** The canvas once two shots, a worker frame apart and with no loading status, are byte-identical. */
export async function settleCanvas(
  page,
  canvas,
  { screenshotTimeout, simSeconds = SETTLE_SIM_SECONDS, waitForTextureWork = true } = {}
) {
  if (simSeconds !== 0) {
    throw new Error(
      `settle contract asks for ${simSeconds}s of simulated time, and this side cannot reach ` +
        'it: the previewer runs no global clock (the animation transport starts stopped, ' +
        'nothing steps physics or GDScript) and settling is a convergence test, not a seek. ' +
        'Reaching a non-zero settle needs a driveable elapsed-time hook in the renderer first.'
    );
  }
  // A whole game world under SwiftShader can take longer to rasterise one frame than Playwright's
  // default action timeout. A per-scene raise keeps an ordinary scene's hang quick to report.
  const shooter = targetShooter(canvas, { timeout: screenshotTimeout });
  const frames = workerFrameGate(page);
  const shot = async () => {
    await frames.awaitFrames();
    const buffer = await shooter.shoot();
    await frames.markShot();
    return buffer;
  };
  // `waitForTextureWork: false` exists only for the control that proves the texture wait matters.
  const statuses = waitForTextureWork ? LOADING_STATUSES : SCENE_STATUSES;
  await page.waitForTimeout(SETTLE_INITIAL_MS);
  const loading = await statusesStillAttached(page, statuses);
  if (loading) return { buffer: null, reason: loading };
  let prev = await shot();
  for (let attempt = 0; attempt < SETTLE_MAX_ATTEMPTS; attempt++) {
    await page.waitForTimeout(SETTLE_INTERVAL_MS);
    // Work that started since the last shot means that shot is not a candidate: wait it
    // out, then start the comparison again from a fresh frame.
    if (await anyStatusAttached(page, statuses)) {
      const stillLoading = await statusesStillAttached(page, statuses);
      if (stillLoading) return { buffer: null, reason: stillLoading };
      prev = await shot();
      continue;
    }
    const cur = await shot();
    if (!cur.equals(prev)) {
      prev = cur;
      continue;
    }
    // The box is measured once per settle, so a target that resized since gives matching crops.
    // A changed box restarts the comparison from a shot of the new box.
    if (!(await shooter.boxChanged())) return { buffer: cur, reason: null };
    prev = await shot();
  }
  return {
    buffer: null,
    reason: `never settled: ${SETTLE_MAX_ATTEMPTS} captures over ${
      SETTLE_MAX_ATTEMPTS * SETTLE_INTERVAL_MS
    }ms all differed`,
  };
}

const byTestId = (id) => `[data-testid="${id}"]`;
/** The selectors of a scene not yet whole: its fixture fetch and its load. */
const SCENE_STATUSES = [FIXTURE_LOADING_TESTID, SCENE_LOAD_STATUS_TESTID].map(byTestId);
/** Those, the texture work that follows them, the loading screen, and a render worker's undrawn change. */
const LOADING_STATUSES = [
  ...SCENE_STATUSES,
  ...[TEXTURE_WORK_STATUS_TESTID, LOADING_SCREEN_TESTID].map(byTestId),
  WORKER_DRAWING_SELECTOR,
];

/**
 * The reason the scene is still loading, or null once it is whole: fetched, drawn, its resources
 * landed and its texture work ended. One check reads every status, since each gives way to the next.
 */
export function sceneStillLoading(page) {
  return statusesStillAttached(page, LOADING_STATUSES);
}

/** Why the opened view has not settled by its statuses, or null: its pixels may move until a seek. */
export async function viewStillOpening(page) {
  await page.waitForTimeout(SETTLE_INITIAL_MS);
  return sceneStillLoading(page);
}

/** The reason a render worker has not drawn the page's last change, or null once it has. */
export function viewStillDrawing(page) {
  return statusesStillAttached(page, [WORKER_DRAWING_SELECTOR]);
}

// A still view can spend several frames capturing reflections after the last program compiles.
function remainingOpenMs(elapsedMs, { idleMs, frameIdleMs, fewestFrames }) {
  if (!Number.isFinite(idleMs) || idleMs < 0) return 0;
  const wait = SCENE_LOAD_WAIT_MS;
  let deadline = 2 * wait;
  if (Number.isFinite(frameIdleMs) && frameIdleMs >= 0) {
    const lastDrop = elapsedMs - frameIdleMs;
    const limit = 3 * wait;
    // Only the first drop to one can extend the wait beyond three intervals.
    const isLastFrame = fewestFrames === 1 && lastDrop < limit;
    const frameDeadline = isLastFrame ? lastDrop + wait : Math.min(limit, lastDrop + wait);
    deadline = Math.max(deadline, frameDeadline);
  }
  return Math.max(0, Math.floor(Math.min(deadline - elapsedMs, wait - idleMs)));
}

/** The last status can disappear between Playwright's timeout and the snapshot. */
export function openingAfterTimeout(elapsedMs, state) {
  const { attached, hasSettled } = state;
  if (attached?.length === 0) return { timeout: 0, reason: null };
  const isOpening = hasSettled
    ? attached?.length === 1 && attached[0] === WORKER_DRAWING_SELECTOR
    : attached?.includes(byTestId(LOADING_SCREEN_TESTID));
  const timeout = isOpening ? remainingOpenMs(elapsedMs, state) : 0;
  const reason = timeout
    ? null
    : `scene still loading after ${elapsedMs}ms: ${attached?.join(', ') ?? 'unknown'}`;
  return { timeout, reason };
}

/** Waits for the same opening throughout. An ask for another frame says nothing about its contents. */
function statusesStillAttached(page, selectors) {
  const start = performance.now();
  return waitForOpening(async (timeout) => {
    try {
      await page.waitForFunction(
        (statuses) => statuses.every((selector) => !document.querySelector(selector)),
        selectors,
        { timeout }
      );
      return null;
    } catch (error) {
      if (error?.name !== 'TimeoutError')
        throw new Error(`waiting for the scene to load: ${error}`, { cause: error });
    }
    const state = await openingState(page, selectors);
    return { ...state, elapsed: Math.round(performance.now() - start) };
  });
}

/** A wait returns null on success or the current opening report when its interval expired. */
export async function waitForOpening(wait) {
  let timeout = SCENE_LOAD_WAIT_MS;
  for (;;) {
    const state = await wait(timeout);
    if (!state) return null;
    const { elapsed } = state;
    const next = openingAfterTimeout(elapsed, state);
    if (next.reason || process.env.TEXTSCENE_LOAD_TIMING === '1') {
      console.log('[load-timing] opening', { ...state, nextWaitMs: next.timeout });
    }
    if (!next.timeout) return next.reason;
    timeout = next.timeout;
  }
}

async function openingState(page, selectors) {
  try {
    const state = await page.waitForFunction(
      ({ selectors, key, screen }) => {
        const attached = selectors.filter((selector) => document.querySelector(selector));
        const fixture = new URLSearchParams(document.location.search).get('fixture');
        // A wait for a later camera move checks only the canvas.
        const opening = selectors.includes(screen) && document.defaultView[key];
        return opening ? { attached, ...opening.progress(fixture, performance.now()) } : { attached };
      },
      { selectors, key: OPENING, screen: byTestId(LOADING_SCREEN_TESTID) },
      { timeout: 2000 }
    );
    try {
      return await state.jsonValue();
    } finally {
      await state.dispose();
    }
  } catch {
    return { attached: null, idleMs: null };
  }
}

/** True while an element matches one of `selectors`. */
function anyStatusAttached(page, selectors) {
  return page.evaluate(
    (statuses) => statuses.some((selector) => document.querySelector(selector)),
    selectors
  );
}

/** Every pixel the same RGBA: a dead GL context or an unrendered scene, never a real frame. */
export function isUniformImage(buffer) {
  const { data } = PNG.sync.read(buffer);
  const [r0, g0, b0, a0] = data;
  for (let i = 4; i < data.length; i += 4) {
    if (data[i] !== r0 || data[i + 1] !== g0 || data[i + 2] !== b0 || data[i + 3] !== a0) {
      return false;
    }
  }
  return true;
}

/**
 * Writes a capture, refusing a uniform one. Two captures of a lost context pass `settleCanvas`. A
 * compare then fails on the diff, but a blank baseline, once written, passes every later compare.
 */
export function writeCaptureImage(path, buffer, what) {
  if (isUniformImage(buffer)) {
    throw new Error(
      `${what}: capture is a single uniform colour throughout — refusing to write it ` +
        `to ${path}. That is a lost WebGL context or an unrendered scene, never a real ` +
        'capture; a node that draws nothing belongs on a `visual: false` sheet.'
    );
  }
  writeChangedImage(path, buffer);
}

/** Writes `buffer` unless `path` holds the same pixels, as two PNG encoders give one picture other bytes. */
export function writeChangedImage(path, buffer) {
  const held = existsSync(path) ? readFileSync(path) : null;
  if (held && isDecodable(held) && compareImages(held, buffer).changedPixels === 0) return;
  writeFileSync(path, buffer);
}

function isDecodable(buffer) {
  try {
    PNG.sync.read(buffer);
    return true;
  } catch {
    // A stopped run leaves an empty or a cut file, which the next one writes again.
    return false;
  }
}
