#!/usr/bin/env node
/**
 * The work budget check: each budget scene, settled in headless Chromium with the Performance
 * overlay on, must draw no more calls and run no render step more often per frame than
 * budgets.json allows. Counts, not times, so software GL on a shared runner measures the same
 * work as a developer's GPU.
 *
 * @example
 *   pnpm test:perf                  # compare every budget scene against budgets.json
 *   pnpm test:perf:update           # rewrite budgets.json from this run, then review and commit it
 *   node scripts/perf/run.mjs --scene glow
 */

/* global document, window, requestAnimationFrame */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  attachDiagnostics,
  clearDiagnostics,
  createCaptureContext,
  errorReport,
  loggedErrors,
  openScene,
  PERFORMANCE_TESTIDS,
  previewPort,
  sceneStillLoading,
  withPreviewBrowser,
} from '../visual/previewServer.mjs';
import { CAMERA_GESTURES, startCameraGesture, zoomStageIn } from './cameraGestures.mjs';
import { commitsPerFrame, countReactCommits, readReactCommits } from './reactCommits.mjs';
import { BUDGET_SCENES, scenesOfShard } from './scenes.mjs';
import { profiledViews, slowestPanelMs } from './recordFrameProfile.mjs';
import { renderThreadOption } from './renderThread.mjs';
import { STEADY_FRAMES, SteadyWork } from './steadyWork.mjs';
import {
  compareToBudget,
  nodeBuildMismatch,
  atlasMismatch,
  blitMismatch,
  blitWork,
  parseWorkCounts,
  particleWorkMismatch,
  positionalShadowMismatch,
  spatialPassMismatch,
  staticSceneMismatch,
  renderCountsOf,
} from './workCounts.mjs';

const BUDGETS_PATH = resolve(import.meta.dirname, 'budgets.json');

/** Shorter than the overlay's 500 ms window, so no window goes unread. */
const READ_INTERVAL_MS = 250;
/** A frame and its successor cover repeated work without a long run of per-draw GPU queries. */
const DRAW_CHECK_FRAMES = 2;
/** A large demo under software GL loads in tens of seconds and draws a few frames a second. */
const MAX_STEADY_WAIT_MS = 180000;
/** Two of the overlay's windows: long enough for a gesture's sweep, out and back. */
const REACT_COMMIT_WINDOW_MS = 1000;

async function main() {
  const { update, scene: only, shard, renderThread } = parseArgs(process.argv.slice(2));
  const listed = shard ? shardScenes(shard) : BUDGET_SCENES;
  const scenes = only ? listed.filter((s) => s.name === only) : listed;
  if (update && renderThread)
    fail("--update writes the render worker's budgets, so it takes no --render-thread", 2);
  if (scenes.length === 0) {
    fail(
      `no budget scene named "${only}" in shard ${shard ?? '1/1'}. Known: ${listed.map((s) => s.name).join(', ')}`,
      2
    );
  }

  const measured = {};
  const unmeasured = [];
  await withPreviewBrowser(previewPort('perf'), async (browser, baseUrl) => {
    const pages = new ProfiledPages(browser);
    for (const scene of scenes) {
      const { work, reason } = await measureScene(await pages.for(scene), baseUrl, scene, renderThread);
      if (work) measured[scene.name] = work;
      else unmeasured.push(`${scene.name}: ${reason}`);
      console.log(`[perf] ${scene.name} ${work ? workSummary(work) : 'not measured'}`);
    }
  });

  if (unmeasured.length > 0) fail(`scene(s) not measured:\n  ${unmeasured.join('\n  ')}`);
  if (update) writeBudgets(measured);
  else checkBudgets(measured);
  process.exit(0);
}

/** A sweep's budget holds no draw count. */
function workSummary({ drawCalls, sceneRenders, reactCommits }) {
  const draws = drawCalls === undefined ? '' : `${drawCalls} draw calls, `;
  return `${draws}${sceneRenders} scene renders, ${reactCommits} React commits a frame`;
}

function shardScenes(shard) {
  try {
    return scenesOfShard(BUDGET_SCENES, shard);
  } catch (error) {
    return fail(error.message, 2);
  }
}

/** Parses `--update`, `--scene`, `--shard` and `--render-thread page`. Anything else exits 2. */
function parseArgs(argv) {
  const opts = { update: false, scene: null, shard: null, renderThread: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--update') opts.update = true;
    else if (argv[i] === '--render-thread') opts.renderThread = renderThreadArgument(argv[++i]);
    else if (argv[i] === '--scene') opts.scene = argv[++i] || fail('--scene needs a scene name', 2);
    else if (argv[i] === '--shard') opts.shard = argv[++i] || fail('--shard needs k/n', 2);
    else fail(`unknown argument: ${argv[i]}`, 2);
  }
  return opts;
}

function renderThreadArgument(value = '') {
  try {
    return renderThreadOption(value);
  } catch (error) {
    return fail(error.message, 2);
  }
}

/** Profiled pages: the editor's serves 2D and 3D scenes, and an In-game scene needs one of its window. */
class ProfiledPages {
  constructor(browser) {
    this.browser = browser;
    this.pages = new Map();
  }

  for({ inGameFrame = null }) {
    const key = inGameFrame ? `in-game:${inGameFrame.width}x${inGameFrame.height}` : 'editor';
    if (!this.pages.has(key)) {
      // A failed open is forgotten, so the next scene of this key tries again and shows its own cause.
      const opened = this.open(inGameFrame);
      opened.catch(() => this.pages.delete(key));
      this.pages.set(key, opened);
    }
    return this.pages.get(key);
  }

  async open(inGameFrame) {
    const context = await createCaptureContext(this.browser, {
      frameOnOpen: !inGameFrame,
      showPerformance: true,
      inGameFrame,
    });
    await countReactCommits(context);
    const page = await context.newPage();
    return { page, diagnostics: attachDiagnostics(page) };
  }
}

/**
 * The scene's steady work per frame, or a reason it has none. Steady counts, not a settled picture,
 * end the wait: an animated scene does the same work each frame, and a frame of a large world under
 * software GL outlasts a screenshot's timeout.
 */
async function measureScene({ page, diagnostics }, baseUrl, scene, renderThread) {
  clearDiagnostics(diagnostics);
  const { target, reason } = await openScene(page, baseUrl, scene.file, {
    renderThread,
    onSlow: (ms) => console.log(`[perf]   ${scene.name}: no network idle within ${ms}ms`),
  });
  if (!target) return { work: null, reason };
  const loading = await sceneStillLoading(page);
  if (loading) return { work: null, reason: loading };
  if (scene.writesEachFrame) await startWritesEachFrame(page, scene.writesEachFrame);
  if (scene.zoomNotches) {
    const noStage = await zoomStageIn(page, scene.zoomNotches);
    if (noStage) return { work: null, reason: noStage };
  }
  if (scene.gesture) {
    const noTarget = await startCameraGesture(page, scene.gesture);
    if (noTarget) return { work: null, reason: noTarget };
  }
  const sweeps = Boolean(scene.gesture && CAMERA_GESTURES[scene.gesture].stepsEachWay);
  const { work, reason: unsteady } = await steadyWork(
    page,
    sweeps ? renderCountsOf : (counts) => counts,
    scene.pointSteps
  );
  if (loggedErrors(diagnostics).length > 0) {
    return { work: null, reason: `console error(s): ${errorReport(diagnostics)}` };
  }
  if (!work) return { work, reason: unsteady };
  const record = async (frames, options) =>
    profiledViews(page, frames, { ...options, frameMs: await slowestPanelMs(page) });
  if (scene.buildOnce || scene.atlases || scene.spatialPasses) {
    const frames = scene.atlases || scene.spatialPasses ? STEADY_FRAMES : DRAW_CHECK_FRAMES;
    const views = await record(frames);
    if (scene.buildOnce) {
      const mismatch = nodeBuildMismatch(views, frames, scene.buildOnce);
      if (mismatch) return { work: null, reason: mismatch };
      console.log(`[perf]   One ${scene.buildOnce} node build per material`);
    }
    if (scene.spatialPasses) {
      const mismatch = spatialPassMismatch(views, frames, scene.spatialPasses);
      if (mismatch) return { work: null, reason: mismatch };
      console.log(`[perf]   Shader scene reads and blocks packed over ${frames} frames`, scene.spatialPasses);
    }
    if (scene.atlases) {
      const mismatch = atlasMismatch(views, frames, scene.atlases);
      if (mismatch) return { work: null, reason: mismatch };
      console.log(`[perf]   Shadow atlas passes over ${frames} frames`, scene.atlases);
    }
  }
  if (scene.blits) {
    const views = await record(DRAW_CHECK_FRAMES, { draws: 'only' });
    const mismatch = blitMismatch(views, DRAW_CHECK_FRAMES, scene.blits);
    if (mismatch) return { work: null, reason: mismatch };
    console.log(
      '[perf]   Blits per frame',
      views.map(({ draws }) => blitWork(draws))
    );
  }
  if (scene.staticBoxes) {
    const views = await record(STEADY_FRAMES);
    const mismatch = staticSceneMismatch(views, STEADY_FRAMES, scene.staticBoxes);
    if (mismatch) return { work: null, reason: mismatch };
    const noun = scene.staticBoxes === 1 ? 'box' : 'boxes';
    console.log(`[perf]   Tested ${scene.staticBoxes} ${noun} without rewrites for ${STEADY_FRAMES} frames`);
  }
  if (scene.retainedShadows) {
    const views = await record(STEADY_FRAMES);
    const mismatch = positionalShadowMismatch(views, STEADY_FRAMES, scene.retainedShadows);
    if (mismatch) return { work: null, reason: mismatch };
    console.log(`[perf]   Reused ${scene.retainedShadows} positional shadows for ${STEADY_FRAMES} frames`);
  }
  if (scene.particleWork) {
    const views = await record(STEADY_FRAMES);
    const mismatch = particleWorkMismatch(views, STEADY_FRAMES, scene.particleWork);
    if (mismatch) return { work: null, reason: mismatch };
    console.log(`[perf]   GPU particles ${scene.particleWork} over ${STEADY_FRAMES} frames`);
  }
  return { work: { ...work, reactCommits: await reactCommitsOver(page) }, reason: null };
}

/** React's commits a frame while the scene's work is steady. */
async function reactCommitsOver(page) {
  const before = await readReactCommits(page);
  await page.waitForTimeout(REACT_COMMIT_WINDOW_MS);
  const commits = commitsPerFrame(before, await readReactCommits(page));
  console.log(`[perf]   ${commits} React commits/frame`);
  return commits;
}

/** Writes the position of `count` children of `parent` on every frame, as a host's code would. */
async function startWritesEachFrame(page, { parent, count, dimension = 3 }) {
  await page.waitForFunction(() => window.textscene !== undefined);
  await page.evaluate(
    ({ parentPath, writes, dimensions }) => {
      const { scene, variant } = window.textscene;
      const children = scene.getNode(parentPath).getChildren();
      let frame = 0;
      const writeFrame = () => {
        frame += 1;
        for (let i = 0; i < writes; i++) {
          const node = children[i % children.length];
          const x = i % 10;
          const y = (frame % 60) / 30;
          const position =
            dimensions === 2 ? `Vector2(${x}, ${y})` : `Vector3(${x}, ${y}, ${Math.floor(i / 10)})`;
          void node.set('position', variant(position));
        }
        requestAnimationFrame(writeFrame);
      };
      requestAnimationFrame(writeFrame);
    },
    { parentPath: parent, writes: count, dimensions: dimension }
  );
}

/** The scene's work once the `budgeted` counts hold steady, or a reason they never did. */
async function steadyWork(page, budgeted, pointSteps) {
  const steady = new SteadyWork();
  let lastWindow = '';
  let lastWindowAt = Date.now();
  for (const deadline = Date.now() + MAX_STEADY_WAIT_MS; Date.now() < deadline;) {
    await page.waitForTimeout(READ_INTERVAL_MS);
    const snapshot = await readOverlay(page);
    const window = JSON.stringify(snapshot);
    if (snapshot.rows.length === 0 || window === lastWindow) continue;
    const frameMs = Number.parseFloat(snapshot.frameMs);
    const frames = (Date.now() - lastWindowAt) / frameMs;
    lastWindow = window;
    lastWindowAt = Date.now();
    const work = steady.observe(budgeted(parseWorkCounts(snapshot, pointSteps)), frames);
    if (work) {
      console.log(`[perf]   ${work.sceneRenders} scene renders/frame, frame interval ${snapshot.frameMs}`);
      console.log(`[perf]   ${work.programs} programs, ${snapshot.load}`);
      console.log(`[perf]   CPU ms a frame: ${stepCpuTimes(snapshot.rows)}`);
      return { work, reason: null };
    }
  }
  return {
    work: null,
    reason: `work never steady within ${MAX_STEADY_WAIT_MS} ms, last window ${lastWindow}`,
  };
}

/** Each step of the overlay with its CPU time, as its first two cells give them. */
function stepCpuTimes(rows) {
  return rows.map(([step, cpuMs]) => `${step} ${cpuMs}`).join(', ');
}

/** Reads the overlay's text, since the capture paints the overlay out. */
function readOverlay(page) {
  return page.evaluate(({ overlay, frameMs, drawCalls, sceneRenders, programs, loadMs, steps, geometry }) => {
    const panel = document.querySelector(`[data-testid="${overlay}"]`);
    const rowsOf = (id) =>
      [...(panel?.querySelectorAll(`[data-testid="${id}"] tbody tr`) ?? [])].map((row) =>
        [...row.children].map((cell) => cell.textContent ?? '')
      );
    return {
      frameMs: panel?.querySelector(`[data-testid="${frameMs}"]`)?.textContent ?? '',
      drawCalls: panel?.querySelector(`[data-testid="${drawCalls}"]`)?.textContent ?? '',
      sceneRenders: panel?.querySelector(`[data-testid="${sceneRenders}"]`)?.textContent ?? '',
      programs: panel?.querySelector(`[data-testid="${programs}"]`)?.textContent ?? '',
      load: panel?.querySelector(`[data-testid="${loadMs}"]`)?.textContent ?? '',
      rows: rowsOf(steps),
      geometry: rowsOf(geometry),
    };
  }, PERFORMANCE_TESTIDS);
}

function checkBudgets(measured) {
  const budgets = readBudgets();
  let overrunScenes = 0;
  for (const [name, work] of Object.entries(measured)) {
    const budget = budgets[name];
    if (!budget) {
      console.error(`[perf] ${name}: no budget. Run pnpm test:perf:update and commit budgets.json.`);
      overrunScenes += 1;
      continue;
    }
    const { overruns, slack } = compareToBudget(work, budget);
    for (const line of overruns) console.error(`[perf] ${name} over budget: ${line}`);
    for (const line of slack) console.log(`[perf] ${name} under budget: ${line}`);
    if (overruns.length > 0) overrunScenes += 1;
  }
  if (overrunScenes > 0) {
    fail(
      `${overrunScenes} scene(s) over budget. Fix the extra work, or, when it is intended, run ` +
        'pnpm test:perf:update and say why in the pull request.'
    );
  }
  console.log(`[perf] PASS: ${Object.keys(measured).length} scene(s) within budget.`);
}

/** Writes the measured work over the budgets of the scenes this run measured, and keeps the rest. */
function writeBudgets(measured) {
  const budgets = { ...readBudgets(), ...measured };
  const ordered = Object.fromEntries(BUDGET_SCENES.map(({ name }) => [name, budgets[name]]));
  writeFileSync(BUDGETS_PATH, `${JSON.stringify(ordered, null, 2)}\n`);
  console.log(
    `[perf] ${Object.keys(measured).length} budget(s) written to ${BUDGETS_PATH}. Review, then commit.`
  );
}

function readBudgets() {
  return JSON.parse(readFileSync(BUDGETS_PATH, 'utf8'));
}

function fail(message, code = 1) {
  console.error(`[perf] ${message}`);
  process.exit(code);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  await main();
}
