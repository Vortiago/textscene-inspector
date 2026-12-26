import { viewStillOpening, windowForCanvas } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';
import { SWITCH_FIXTURE, viewButton } from './modeSwitchScenario.mjs';

// The probe runs in each realm before its first draw, including frames before the view owns the render.
function watchDrawingBuffer() {
  const prototype = globalThis.WebGL2RenderingContext?.prototype;
  if (!prototype) return;
  const counts = { draws: 0, withDepth: 0, tests: 0, writes: 0 };
  globalThis.__drawingBuffer = counts;
  function observe(gl) {
    if (gl.isContextLost() || gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) !== null) return;
    counts.draws++;
    if (gl.getContextAttributes()?.depth !== false) counts.withDepth++;
    if (gl.isEnabled(gl.DEPTH_TEST)) counts.tests++;
    if (gl.getParameter(gl.DEPTH_WRITEMASK)) counts.writes++;
  }

  // A BatchedMesh can issue several draws with one call on the extension.
  const wrapped = new WeakSet();
  const { getExtension } = prototype;
  prototype.getExtension = function (name) {
    const extension = getExtension.call(this, name);
    if (name === 'WEBGL_multi_draw' && extension && !wrapped.has(extension)) {
      wrapped.add(extension);
      watch(extension, this);
    }
    return extension;
  };
  watch(prototype);

  function watch(api, context) {
    for (const name in api) {
      if (!/^(draw(Arrays|Elements|RangeElements)|multiDraw)/.test(name)) continue;
      const draw = api[name];
      api[name] = function (...args) {
        observe(context ?? this);
        return draw.apply(this, args);
      };
    }
  }
}

async function countsOn(page, thread) {
  const realms = thread === 'page' ? [page] : page.workers();
  const total = { draws: 0, withDepth: 0, tests: 0, writes: 0 };
  for (const realm of realms) {
    const counts = await realm.evaluate(() => globalThis.__drawingBuffer);
    if (counts) for (const name of Object.keys(total)) total[name] += counts[name];
  }
  return total;
}

// The worker can draw a frame after the page reports the view open.
async function afterDraw(page, thread, opened) {
  const deadline = Date.now() + 30_000;
  let drawn;
  do {
    await page.waitForTimeout(50);
    drawn = await countsOn(page, thread);
  } while (drawn.draws === opened.draws && Date.now() < deadline);
  return drawn;
}

// Count draws while the view loads. Require a draw after it opens.
export function countsForView(previous, opened, settled) {
  const counts = { ...settled };
  if (previous) for (const name of Object.keys(counts)) counts[name] -= previous[name];
  return { ...counts, drawsWhileOpen: settled.draws - opened.draws };
}

async function drawViews(browser, baseUrl, thread) {
  const probe = [[watchDrawingBuffer, undefined]];
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SWITCH_FIXTURE,
    viewport: windowForCanvas({ width: 480, height: 270 }),
    label: `drawing buffer, ${thread}`,
    initScripts: probe,
    workerScripts: probe,
    params: thread === 'page' ? { renderThread: 'page' } : {},
  });
  const views = {};
  let previous;
  try {
    for (const mode of ['3D', '2D', 'In-game']) {
      const button = viewButton(page, mode);
      if (mode !== '3D') await button.click();
      const loading = await viewStillOpening(page);
      if (loading) throw new Error(`[${mode}] ${loading}`);
      if ((await button.getAttribute('aria-pressed')) !== 'true') {
        throw new Error(`[drawing buffer, ${thread}] expected the ${mode} view to open`);
      }
      const opened = await countsOn(page, thread);
      const settled = await afterDraw(page, thread, opened);
      views[mode] = countsForView(previous, opened, settled);
      previous = settled;
    }
    return { diagnostics, views };
  } finally {
    await context.close();
  }
}

export async function runDrawingBufferScenario(browser, baseUrl) {
  return {
    page: await drawViews(browser, baseUrl, 'page'),
    worker: await drawViews(browser, baseUrl, 'worker'),
  };
}

export function checkDrawingBuffer(gate, results) {
  for (const [thread, { diagnostics, views }] of Object.entries(results)) {
    const label = `[drawing buffer, ${thread}]`;
    for (const [mode, counts] of Object.entries(views)) {
      const problem = drawingBufferProblem(counts);
      gate.check(!problem, `${label} ${mode} ${problem}`);
    }
    checkDiagnostics(gate, label, diagnostics);
  }
}

export function drawingBufferProblem({ drawsWhileOpen, withDepth, tests, writes }) {
  if (tests || writes) return `${tests} depth tests, ${writes} depth writes. 3D content draws into a target.`;
  if (withDepth) return `${withDepth} draws with a depth attachment. Expected a colour-only canvas.`;
  return drawsWhileOpen > 0 ? null : 'No draw reached the drawing buffer while this view was open.';
}
