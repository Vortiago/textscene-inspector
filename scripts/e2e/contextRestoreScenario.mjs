import { askedFrames } from '../visual/preview/workerFrames.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

/** The message a realm's held contexts take, as `{ kind, isLost }`. */
const CONTEXT_MESSAGE = 'textscene-e2e-context';
/** Long enough for the realm to see the loss before the restore. */
const LOST_MS = 500;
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

/** Holds each WebGL2 context the realm makes, and loses or restores them all on the message. */
function holdContexts(kind) {
  const canvasClass = typeof window === 'undefined' ? OffscreenCanvas : HTMLCanvasElement;
  const nativeGetContext = canvasClass.prototype.getContext;
  // A lost context answers no extension, so each is fetched while the context lives.
  const extensions = new Map();
  canvasClass.prototype.getContext = function getContext(type, ...rest) {
    const context = nativeGetContext.call(this, type, ...rest);
    if (type === 'webgl2' && context) extensions.set(context, context.getExtension('WEBGL_lose_context'));
    return context;
  };
  const setLost = (isLost) => {
    for (const [context, extension] of extensions) {
      if (isLost && !context.isContextLost()) extension?.loseContext();
      if (!isLost && context.isContextLost()) extension?.restoreContext();
    }
  };
  globalThis.__textsceneSetContextsLost = setLost;
  if (typeof window !== 'undefined') return;
  // The worker's own channel ignores a message of this kind.
  globalThis.addEventListener('message', (event) => {
    if (event.data?.kind === kind) setLost(event.data.isLost);
  });
}

/** Keeps the page's workers, so the scenario can message the render worker's contexts. */
function keepWorkers() {
  const workers = [];
  window.__textsceneWorkers = workers;
  window.Worker = class extends window.Worker {
    constructor(...args) {
      super(...args);
      workers.push(this);
    }
  };
}

function setContextsLost(page, isLost) {
  return page.evaluate(
    ([kind, lost]) => {
      window.__textsceneSetContextsLost(lost);
      for (const worker of window.__textsceneWorkers) worker.postMessage({ kind, isLost: lost });
    },
    [CONTEXT_MESSAGE, isLost]
  );
}

async function pixelsChangedByRestore(browser, baseUrl, fixture, params) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture,
    label: `context restore, ${fixture}`,
    initScripts: [
      [holdContexts, CONTEXT_MESSAGE],
      [keepWorkers, undefined],
    ],
    workerScripts: [[holdContexts, CONTEXT_MESSAGE]],
    params,
  });
  try {
    const before = await shootCanvas(page, 'context restore');
    await setContextsLost(page, true);
    await page.waitForTimeout(LOST_MS);
    const framesAtRestore = await askedFrames(page);
    await setContextsLost(page, false);
    const after = await shootCanvas(page, 'context restore');
    await page.waitForTimeout(STILL_MS);
    const later = await shootCanvas(page, 'context restore');
    const framesAfter = await askedFrames(page);
    const changed = Math.max(diffMask(before, after).diffPixels, diffMask(before, later).diffPixels);
    return { changed, framesAtRestore, framesAfter, diagnostics };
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
  for (const [thread, { changed, diagnostics }] of Object.entries(results)) {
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
