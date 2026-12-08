/* global document, window, Document, MutationObserver, WebGL2RenderingContext */

/** The prefix of each console line the recorder writes, which `recordLoadTimingWhenOn` reads. */
export const LOAD_TIMING_PREFIX = '[load-timing] ';

/** An init script that logs the load of a page or a frame as `prefix` + JSON lines, navigation first. */
export function installPageRecorder(prefix) {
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
  // A preview holds a handful before its canvas; a frame that never draws one stops growing here.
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
    emit({ kind: 'first-draw', ms, shaderLengths: lengths });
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

  new PerformanceObserver((list) => {
    for (const task of list.getEntries()) {
      emit({ kind: 'long-task', ms: Math.round(task.duration), from: Math.round(task.startTime) });
    }
  }).observe({ type: 'longtask', buffered: true });

  let isCanvasSeen = false;
  let canvasObserver = null;
  const seeCanvas = (canvases) => {
    if (canvases.length === 0) return false;
    isCanvasSeen = true;
    canvasObserver?.disconnect();
    startLoad();
    emit({ kind: 'canvas' });
    return true;
  };
  const watchCanvas = () => {
    canvasObserver?.disconnect();
    const canvases = document.getElementsByTagName('canvas');
    if (isCanvasSeen || seeCanvas(canvases)) return;
    canvasObserver = new MutationObserver(() => seeCanvas(canvases));
    canvasObserver.observe(document.documentElement, { childList: true, subtree: true });
  };
  const listenForLoad = () => window.addEventListener('load', () => emit({ kind: 'load' }), { once: true });
  if (document.documentElement) watchCanvas();
  else document.addEventListener('DOMContentLoaded', watchCanvas, { once: true });
  listenForLoad();
  // `document.open` erases this window's listeners and keeps its prototypes, so a written page is seen here.
  const { open, close } = Document.prototype;
  Document.prototype.open = function (...args) {
    const result = open.apply(this, args);
    if (this === document && !isLoadStarted) {
      held.length = 0;
      loadStartedAt = now();
    }
    return result;
  };
  // Inline scripts run in `write`, so a written page's load starts at `open` and its canvas watch at `close`.
  Document.prototype.close = function () {
    const result = close.call(this);
    if (this === document && !isLoadStarted) {
      watchCanvas();
      listenForLoad();
    }
    return result;
  };
}
