import { basename } from 'node:path';
import { SCENE_LOAD_WAIT_MS } from '../visual/preview/appContract.mjs';
import { writeFailureArtifacts } from '../visual/run/baselines.mjs';
import {
  afterDraw,
  countsOn,
  holdContexts,
  setContextsLost,
  watchDrawingBuffer,
} from '../visual/preview/webglContexts.mjs';
import { FIXTURE_3D } from './editorViewScenarios.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas, SMALL_DESKTOP_WINDOW } from './openFixture.mjs';

/** A second shot this long after the first, so a part restored only every other frame shows. */
const STILL_MS = 1500;
/** The compositor's anti-aliased edges may move a few pixels between two shots of one drawing. */
const MAX_CHANGED_PIXELS = 50;

/** three's geometries of the lost context delete their buffers on dispose (r187 `WebGLGeometries.js:10`). */
const STALE_DELETES = [
  /^WebGL: INVALID_OPERATION: delete(VertexArray)?: object does not belong to this context/,
];

async function pixelsChangedByRestore(browser, baseUrl, fixture, thread) {
  const label = `context restore, ${fixture}, ${thread}`;
  const probes = [
    [holdContexts, undefined],
    [watchDrawingBuffer, undefined],
  ];
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture,
    label,
    initScripts: probes,
    workerScripts: probes,
    viewport: fixture === FIXTURE_3D ? undefined : SMALL_DESKTOP_WINDOW,
    params: thread === 'page' ? { renderThread: 'page' } : {},
  });
  try {
    const before = await shootCanvas(page, label);
    const realms = thread === 'page' ? [page] : page.workers();
    const lost = await setContextsLost(realms, true);
    // A worker can request another frame while the canvas still shows its last draw.
    const whileLost = await countsOn(page, thread);
    const restored = await setContextsLost(realms, false);
    const drawn = await afterDraw(page, thread, whileLost, SCENE_LOAD_WAIT_MS);
    const after = await shootCanvas(page, label);
    await page.waitForTimeout(STILL_MS);
    const later = await shootCanvas(page, label);
    const firstChange = diffMask(before, after).diffPixels;
    const laterChange = diffMask(before, later).diffPixels;
    const changed = Math.max(firstChange, laterChange);
    if (changed > MAX_CHANGED_PIXELS) {
      const prefix = `restore-${basename(fixture, '.tscn')}-${thread}`;
      for (const [stage, image] of Object.entries({ before, after, later })) {
        writeFailureArtifacts({ name: `${prefix}-${stage}` }, image, {});
      }
      console.error(
        `[${label}] changed first=${firstChange} later=${laterChange}. See scripts/visual/output/${prefix}-*.actual.png`
      );
    }
    return { changed, diagnostics, lost, restored, drawsAfterRestore: drawn.draws - whileLost.draws };
  } finally {
    await context.close();
  }
}

/** The pixels a lost and restored context changes, drawn by the page and by the render worker. */
export async function runContextRestoreScenario(browser, baseUrl, fixture) {
  return {
    page: await pixelsChangedByRestore(browser, baseUrl, fixture, 'page'),
    worker: await pixelsChangedByRestore(browser, baseUrl, fixture, 'worker'),
  };
}

export function contextRestoreProblem({ lost, restored, drawsAfterRestore }) {
  if (!(lost > 0 && restored === lost)) return `Lost ${lost} rendering contexts and restored ${restored}.`;
  return drawsAfterRestore > 0 ? null : 'No draw reached the canvas after context restoration.';
}

export function checkContextRestore(gate, results, fixture) {
  for (const [thread, result] of Object.entries(results)) {
    const label = `[context restore, ${fixture}, ${thread}]`;
    const { changed, diagnostics } = result;
    const problem = contextRestoreProblem(result);
    gate.check(!problem, `${label} ${problem}`);
    gate.check(
      changed <= MAX_CHANGED_PIXELS,
      `${label} A restored context changed ${changed} px, expected at most ${MAX_CHANGED_PIXELS}.`
    );
    checkDiagnostics(gate, label, diagnostics, { expectedWarnings: STALE_DELETES });
  }
}
