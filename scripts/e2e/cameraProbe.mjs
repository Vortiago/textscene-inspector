/* global window, document, WebGL2RenderingContext */
// These globals exist only in the browser this function is serialised into.

/** The probe wraps the page's WebGL, which a render worker does not share, so the page draws the view. */
export const VIEW_PROBE_PARAMS = { renderThread: 'page' };

/**
 * Installed with `context.addInitScript(installViewMatrixProbe)` before the
 * app's scripts run. Self-contained, since no closure over this module survives
 * `Function.prototype.toString` serialisation.
 */
export function installViewMatrixProbe() {
  const byCanvas = new WeakMap();
  window.__tscnCameraProbe = { byCanvas };

  // `SceneData` opens with two mat4s, then the camera's world transform as three rows (scene_data_inc.glsl).
  const INV_PROJECTION = 16;
  const INV_VIEW_ROWS = 32;

  /** True when the first two matrices multiply to the identity: a projection and its inverse. */
  function opensWithProjection(floats) {
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 4; column++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += floats[k * 4 + row] * floats[INV_PROJECTION + column * 4 + k];
        if (!Number.isFinite(sum) || Math.abs(sum - (row === column ? 1 : 0)) > 1e-3) return false;
      }
    }
    return true;
  }

  /** True when the block holds the canvas size as a pair, as the main pass's `viewport_size`. */
  function holdsViewport(floats, canvas) {
    for (let index = INV_VIEW_ROWS; index + 1 < floats.length; index += 2) {
      if (floats[index] === canvas.width && floats[index + 1] === canvas.height) return true;
    }
    return false;
  }

  /** three's `matrixWorldInverse.elements` from the world rows of a rigid camera, which has no scale. */
  function viewMatrixOf(floats) {
    const at = (row, column) => floats[INV_VIEW_ROWS + row * 4 + column];
    const matrix = new Array(16).fill(0);
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) matrix[column * 4 + row] = at(column, row);
      matrix[12 + row] = -(at(0, row) * at(0, 3) + at(1, row) * at(1, 3) + at(2, row) * at(2, 3));
    }
    matrix[15] = 1;
    return matrix;
  }

  /** Source offsets and lengths count elements. A zero length runs to the end of the view. */
  function bytesOf(source, offset = 0, length = 0) {
    const stride = source.BYTES_PER_ELEMENT ?? 1;
    const start = offset * stride;
    const size = length ? length * stride : source.byteLength - start;
    return new Uint8Array(source.buffer ?? source, (source.byteOffset ?? 0) + start, size);
  }

  function observe(canvas, bytes) {
    const floats = new Float32Array(bytes.buffer, 0, Math.floor(bytes.length / 4));
    if (floats.length < INV_VIEW_ROWS + 12 || !opensWithProjection(floats) || !holdsViewport(floats, canvas))
      return;
    const entry = byCanvas.get(canvas) ?? { updates: 0, matrix: null };
    entry.matrix = viewMatrixOf(floats);
    entry.updates += 1;
    byCanvas.set(canvas, entry);
  }

  /** Mirror each bound block. Navigation can write just the world rows, leaving the projection intact. */
  function patch(proto) {
    if (!proto) return;
    const buffers = new WeakMap();
    const { bufferData, bufferSubData } = proto;
    proto.bufferData = function patchedBufferData(...args) {
      const result = bufferData.apply(this, args);
      const [target, source, , offset, length] = args;
      if (target !== this.UNIFORM_BUFFER || source == null) return result;
      const buffer = this.getParameter(this.UNIFORM_BUFFER_BINDING);
      if (!buffer) return result;
      const bytes =
        typeof source === 'number' ? new Uint8Array(source) : bytesOf(source, offset, length).slice();
      buffers.set(buffer, bytes);
      if (typeof source !== 'number') observe(this.canvas, bytes);
      return result;
    };
    proto.bufferSubData = function patchedBufferSubData(...args) {
      const result = bufferSubData.apply(this, args);
      const [target, dstOffset, source, offset, length] = args;
      if (target !== this.UNIFORM_BUFFER) return result;
      const bytes = buffers.get(this.getParameter(this.UNIFORM_BUFFER_BINDING));
      if (bytes) {
        bytes.set(bytesOf(source, offset, length), dstOffset);
        observe(this.canvas, bytes);
      }
      return result;
    };
  }

  patch(typeof WebGL2RenderingContext !== 'undefined' ? WebGL2RenderingContext.prototype : undefined);

  // The viewport's GL canvas is the largest on the page: offscreen passes mount
  // small ones. The same heuristic as `readCanvasDataUrl` in
  // `scripts/vscode/driveScene.mjs`.
  window.__tscnReadViewMatrix = function tscnReadViewMatrix() {
    let best = null;
    for (const canvas of document.querySelectorAll('canvas')) {
      const entry = byCanvas.get(canvas);
      if (!entry) continue;
      const area = canvas.width * canvas.height;
      if (!best || area > best.area) best = { area, canvas, entry };
    }
    if (!best) return null;
    return {
      matrix: best.entry.matrix,
      updates: best.entry.updates,
      width: best.canvas.width,
      height: best.canvas.height,
    };
  };
}

/**
 * Exact equality of two 16-element view matrices cloned from the same
 * `Float32Array` layout. `Object.is` states the equality rule explicitly.
 */
export function matricesEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== 16 || b.length !== 16) return false;
  return a.every((value, index) => Object.is(value, b[index]));
}

/** Equality within `tolerance` per element, for a matrix the app rebuilt from a stored pose. */
export function matricesClose(a, b, tolerance) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== 16 || b.length !== 16) return false;
  return a.every((value, index) => Math.abs(value - b[index]) < tolerance);
}

/** Fixed-precision one-line rendering for a failure message. */
export function formatMatrix(matrix) {
  if (!Array.isArray(matrix)) return String(matrix);
  return `[${matrix.map((value) => value.toFixed(6)).join(', ')}]`;
}

/** What the probe last captured on the viewport's canvas, or null before any upload. */
export function readViewProbe(page) {
  return page.evaluate(() => window.__tscnReadViewMatrix());
}
