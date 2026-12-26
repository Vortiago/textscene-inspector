import { windowForCanvas } from '../visual/preview/appContract.mjs';
import { FIXTURE_3D } from './editorViewScenarios.mjs';
import { askedFrames } from '../visual/preview/workerFrames.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

/** A second shot this long after the first, so a part restored only every other frame shows. */
const STILL_MS = 1500;
/** The compositor's anti-aliased edges may move a few pixels between two shots of one drawing. */
const MAX_CHANGED_PIXELS = 50;

/** three's geometries of the lost context delete their buffers on dispose (r187 `WebGLGeometries.js:10`). */
const STALE_DELETES = [
  /^WebGL: INVALID_OPERATION: delete(VertexArray)?: object does not belong to this context/,
];

/* global OffscreenCanvas, HTMLCanvasElement, window */
// These globals exist only in the realm that runs the init script.

/** Only the renderer cancels the loss event. The image readback context cannot be restored. */
function holdContexts() {
  const canvasClass = typeof window === 'undefined' ? OffscreenCanvas : HTMLCanvasElement;
  const nativeGetContext = canvasClass.prototype.getContext;
  const extensions = new Map();
  const held = new Set();
  canvasClass.prototype.getContext = function getContext(type, ...rest) {
    const context = nativeGetContext.call(this, type, ...rest);
    if (type === 'webgl2' && context && !extensions.has(context)) {
      extensions.set(context, context.getExtension('WEBGL_lose_context'));
    }
    return context;
  };
  globalThis.__textsceneSetContextsLost = async (lose) => {
    const event = lose ? 'webglcontextlost' : 'webglcontextrestored';
    const changes = [];
    for (const [context, extension] of extensions) {
      if (!extension || (lose ? context.isContextLost() : !held.has(context))) continue;
      changes.push(
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`No ${event} event`)), 30_000);
          context.canvas.addEventListener(
            event,
            (e) => {
              clearTimeout(timer);
              if (lose && e.defaultPrevented) held.add(context);
              if (!lose) held.delete(context);
              resolve(!lose || e.defaultPrevented);
            },
            { once: true }
          );
          if (lose) extension.loseContext();
          else extension.restoreContext();
        })
      );
    }
    return (await Promise.all(changes)).filter(Boolean).length;
  };
}

async function setContextsLost(realms, lost) {
  const counts = await Promise.all(
    realms.map((realm) => realm.evaluate((lose) => globalThis.__textsceneSetContextsLost(lose), lost))
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

async function pixelsChangedByRestore(browser, baseUrl, fixture, params) {
  const label = `context restore, ${fixture}`;
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture,
    label,
    initScripts: [[holdContexts, undefined]],
    workerScripts: [[holdContexts, undefined]],
    viewport: fixture === FIXTURE_3D ? undefined : windowForCanvas({ width: 480, height: 270 }),
    params,
  });
  try {
    const before = await shootCanvas(page, label);
    const realms = params.renderThread === 'page' ? [page] : page.workers();
    const lost = await setContextsLost(realms, true);
    const framesAtRestore = await askedFrames(page);
    const restored = await setContextsLost(realms, false);
    const after = await shootCanvas(page, label);
    await page.waitForTimeout(STILL_MS);
    const later = await shootCanvas(page, label);
    const framesAfter = await askedFrames(page);
    const changed = Math.max(diffMask(before, after).diffPixels, diffMask(before, later).diffPixels);
    return { changed, framesAtRestore, framesAfter, diagnostics, lost, restored };
  } finally {
    await context.close();
  }
}

/** The pixels a lost and restored context changes, drawn by the page and by the render worker. */
export async function runContextRestoreScenario(browser, baseUrl, fixture) {
  return {
    page: await pixelsChangedByRestore(browser, baseUrl, fixture, { renderThread: 'page' }),
    worker: await pixelsChangedByRestore(browser, baseUrl, fixture, {}),
  };
}

export function checkContextRestore(gate, results, fixture) {
  // A worker's canvas keeps its last frame while lost, so only a frame after the restore proves a drawing.
  gate.check(
    results.worker.framesAfter > results.worker.framesAtRestore,
    `[context restore, ${fixture}] the render worker drew no frame after the restore`
  );
  for (const [thread, { changed, diagnostics, lost, restored }] of Object.entries(results)) {
    gate.check(
      lost > 0 && restored === lost,
      `[context restore, ${fixture}, ${thread}] lost ${lost} rendering contexts and restored ${restored}`
    );
    gate.check(
      changed <= MAX_CHANGED_PIXELS,
      `[context restore, ${fixture}] drawn by the ${thread}: a lost and restored context changed ${changed} px, ` +
        `expected at most ${MAX_CHANGED_PIXELS}`
    );
    checkDiagnostics(gate, `[context restore, ${fixture}, ${thread}]`, diagnostics, {
      expectedWarnings: STALE_DELETES,
    });
  }
}
