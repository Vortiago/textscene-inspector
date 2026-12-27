/* global OffscreenCanvas, HTMLCanvasElement, window */

/**
 * Only the renderer cancels the loss event. The image readback context cannot be restored.
 * @canonical Hold the WebGL contexts a page or worker can restore
 */
export function holdContexts(size) {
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
      if (lose && size && (context.canvas.width !== size.width || context.canvas.height !== size.height))
        continue;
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

/** @canonical Lose or restore the rendering contexts and report how many received the event */
export async function setContextsLost(realms, lost) {
  const counts = await Promise.all(
    realms.map((realm) => realm.evaluate((lose) => globalThis.__textsceneSetContextsLost(lose), lost))
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

/** @canonical Count draws to the canvas in a page or worker, including the first frame */
export function watchDrawingBuffer(size) {
  const prototype = globalThis.WebGL2RenderingContext?.prototype;
  if (!prototype) return;
  const counts = { draws: 0, withDepth: 0, tests: 0, writes: 0 };
  globalThis.__drawingBuffer = counts;
  function observe(gl) {
    if (size && (gl.canvas.width !== size.width || gl.canvas.height !== size.height)) return;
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

/** @canonical Drawing buffer totals on the selected render thread */
export async function countsOn(page, thread) {
  const realms = thread === 'page' ? [page] : page.workers();
  const total = { draws: 0, withDepth: 0, tests: 0, writes: 0 };
  for (const realm of realms) {
    const counts = await realm.evaluate(() => globalThis.__drawingBuffer);
    if (counts) for (const name of Object.keys(total)) total[name] += counts[name];
  }
  return total;
}

// The worker can draw a frame after the page reports the view open.
/** @canonical Wait for a new draw to the canvas after a view change */
export async function afterDraw(page, thread, opened, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let drawn;
  do {
    await page.waitForTimeout(50);
    drawn = await countsOn(page, thread);
  } while (drawn.draws === opened.draws && Date.now() < deadline);
  return drawn;
}

// Count draws while the view loads. Require a draw after it opens.
/** @canonical Count loading draws and require a draw in the open view */
export function countsForView(previous, opened, settled) {
  const counts = { ...settled };
  if (previous) for (const name of Object.keys(counts)) counts[name] -= previous[name];
  return { ...counts, drawsWhileOpen: settled.draws - opened.draws };
}

/** @canonical Explain why a drawing buffer failed the view check */
export function drawingBufferProblem({ drawsWhileOpen, withDepth, tests, writes }) {
  if (tests || writes) return `${tests} depth tests, ${writes} depth writes. 3D content draws into a target.`;
  if (withDepth) return `${withDepth} draws with a depth attachment. Expected a colour-only canvas.`;
  return drawsWhileOpen > 0 ? null : 'No draw reached the drawing buffer while this view was open.';
}
