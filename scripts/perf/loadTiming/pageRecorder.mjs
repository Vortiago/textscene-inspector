/* global document, window, Document, HTMLCanvasElement, MutationObserver, WebGL2RenderingContext */

/** The prefix of each console line the recorder writes, which `recordLoadTimingWhenOn` reads. */
export const LOAD_TIMING_PREFIX = '[load-timing] ';

/** An init script that logs the load of a page or a frame as `prefix` + JSON lines, navigation first. */
export function installPageRecorder(prefix, watchDraws = installDrawRecorder, inWorkers, sourceFor) {
  const isFrame = window !== window.top;
  // A frame keeps its blank first window: the browser reuses it for the frame's first same-origin page.
  if (!isFrame && window.location.protocol === 'about:') return;
  const now = () => Math.round(performance.now());
  let loadStartedAt = now();
  const frame = isFrame ? Math.random().toString(36).slice(2) : undefined;
  const log = (event) => console.log(prefix + JSON.stringify({ frame, ...event }));
  // A frame starts its load at its first canvas, so a frame of the VS Code workbench starts none.
  let isLoadStarted = !isFrame;
  const held = [];
  // A preview holds a handful before its canvas. A frame that never draws one stops growing here.
  const heldLimit = 200;
  const emit = (event) => {
    const stamped = { at: now(), ...event };
    if (isLoadStarted) {
      log(stamped);
      return;
    }
    held.push(stamped);
    if (held.length > heldLimit) held.shift();
  };
  const startLoad = () => {
    if (isLoadStarted) return;
    isLoadStarted = true;
    // A title, not the query: VS Code's webview query is its own plumbing.
    log({ kind: 'navigate', at: loadStartedAt, label: document.title || window.location.pathname });
    held.forEach(log);
  };
  if (!isFrame) emit({ kind: 'navigate', label: window.location.search });

  if (isFrame) window.__recordPreviewCapture = (state) => emit({ kind: 'capture', state });
  watchDraws({ emit });
  if (inWorkers && typeof globalThis.Worker === 'function') {
    inWorkers([sourceFor([watchDraws, { prefix, frame, pageOrigin: performance.timeOrigin }])]);
  }

  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) {
      emit({ kind: 'long-task', ms: Math.round(task.duration), from: Math.round(task.startTime) });
    }
  }).observe({ type: 'longtask', buffered: true });

  let isCanvasSeen = false;
  let watchedDocument = null;
  let canvasObserver = null;
  const seeCanvas = () => {
    if (isCanvasSeen || document.getElementsByTagName('canvas').length === 0) return;
    isCanvasSeen = true;
    canvasObserver.disconnect();
    startLoad();
    emit({ kind: 'canvas' });
  };
  const emitLoad = () => emit({ kind: 'load' });
  const watchDocument = () => {
    watchedDocument = document;
    canvasObserver?.disconnect();
    canvasObserver = new MutationObserver(seeCanvas);
    // The node, not its root element: `document.open` keeps the node and removes the element.
    canvasObserver.observe(document, { childList: true, subtree: true });
    // A new document erases this window's listeners. The DOM adds one function once only.
    window.addEventListener('load', emitLoad);
    seeCanvas();
  };
  watchDocument();
  // A page written into a frame starts a new load there, at `open`, as its inline scripts run in `write`.
  const { open } = Document.prototype;
  Document.prototype.open = function (...args) {
    const result = open.apply(this, args);
    if (this === document && isFrame) {
      isLoadStarted = false;
      isCanvasSeen = false;
      held.length = 0;
      loadStartedAt = now();
      watchDocument();
    }
    return result;
  };
  // A blank window reused for its frame's first page keeps only its prototypes, so that page is seen here.
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (...args) {
    if (document !== watchedDocument) watchDocument();
    return getContext.apply(this, args);
  };
}

/** The same WebGL hooks run on a page or in an OffscreenCanvas worker before its first program. */
export function installDrawRecorder({ emit, prefix, frame, pageOrigin }) {
  if (typeof WebGL2RenderingContext === 'undefined') return;
  // A worker has its own time origin. Keep the page or webview frame's clock and load.
  const report =
    emit ??
    ((event) => {
      const at = Math.round(performance.timeOrigin - pageOrigin + performance.now());
      console.log(prefix + JSON.stringify({ frame, at, worker: true, ...event }));
    });
  const shaderLengths = new WeakMap();
  const programShaders = new WeakMap();
  const currentProgram = new WeakMap();
  const drawn = new WeakSet();
  const pixel = new Uint8Array(4);
  const gl = WebGL2RenderingContext.prototype;
  const { shaderSource, attachShader, useProgram } = gl;
  gl.shaderSource = function (shader, source) {
    shaderLengths.set(shader, source.length);
    return shaderSource.call(this, shader, source);
  };
  gl.attachShader = function (program, shader) {
    if (!programShaders.has(program)) programShaders.set(program, []);
    programShaders.get(program).push(shader);
    return attachShader.call(this, program, shader);
  };
  gl.useProgram = function (program) {
    currentProgram.set(this, program);
    return useProgram.call(this, program);
  };
  // A default-framebuffer read waits for the GPU, unlike `finish`: a bound one can refuse it, multisampled.
  const waitForGpu = (context) => {
    const packParameters = [context.PACK_ROW_LENGTH, context.PACK_SKIP_PIXELS, context.PACK_SKIP_ROWS];
    const packValues = packParameters.map((parameter) => context.getParameter(parameter));
    const readFramebuffer = context.getParameter(context.READ_FRAMEBUFFER_BINDING);
    const packBuffer = context.getParameter(context.PIXEL_PACK_BUFFER_BINDING);
    for (const parameter of packParameters) context.pixelStorei(parameter, 0);
    context.bindFramebuffer(context.READ_FRAMEBUFFER, null);
    context.bindBuffer(context.PIXEL_PACK_BUFFER, null);
    context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
    context.bindBuffer(context.PIXEL_PACK_BUFFER, packBuffer);
    context.bindFramebuffer(context.READ_FRAMEBUFFER, readFramebuffer);
    packParameters.forEach((parameter, index) => context.pixelStorei(parameter, packValues[index]));
  };
  const timeFirstDraw = (context, draw, target, args) => {
    const program = currentProgram.get(context);
    if (!program || drawn.has(program)) return draw.apply(target, args);
    drawn.add(program);
    const start = performance.now();
    const result = draw.apply(target, args);
    waitForGpu(context);
    const ms = Math.round(performance.now() - start);
    const lengths = (programShaders.get(program) ?? []).map((shader) => shaderLengths.get(shader) ?? 0);
    report({ kind: 'first-draw', ms, shaderLengths: lengths });
    return result;
  };
  const drawNames = [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
    'drawRangeElements',
  ];
  for (const name of drawNames) {
    const draw = gl[name];
    gl[name] = function (...args) {
      return timeFirstDraw(this, draw, this, args);
    };
  }
  // three.js draws a BatchedMesh through the extension's own entry points.
  const multiDrawNames = [
    'multiDrawArraysWEBGL',
    'multiDrawElementsWEBGL',
    'multiDrawArraysInstancedWEBGL',
    'multiDrawElementsInstancedWEBGL',
  ];
  const wrappedExtensions = new WeakSet();
  const { getExtension } = gl;
  gl.getExtension = function (name) {
    const extension = getExtension.call(this, name);
    if (name !== 'WEBGL_multi_draw' || !extension || wrappedExtensions.has(extension)) return extension;
    wrappedExtensions.add(extension);
    for (const drawName of multiDrawNames) {
      const draw = extension[drawName];
      if (typeof draw !== 'function') continue;
      extension[drawName] = (...args) => timeFirstDraw(this, draw, extension, args);
    }
    return extension;
  };
}
