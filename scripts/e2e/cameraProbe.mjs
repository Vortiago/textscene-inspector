/* global window, document, WebGL2RenderingContext */
// These globals exist only in the browser this function is serialised into.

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
        if (Math.abs(sum - (row === column ? 1 : 0)) > 1e-3) return false;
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

  function patch(proto) {
    if (!proto) return;
    const originalBufferSubData = proto.bufferSubData;
    proto.bufferSubData = function patchedBufferSubData(target, dstOffset, source, srcOffset = 0, ...rest) {
      if (target === this.UNIFORM_BUFFER && dstOffset === 0 && this.canvas && ArrayBuffer.isView(source)) {
        const byteOffset = source.byteOffset + srcOffset * (source.BYTES_PER_ELEMENT ?? 1);
        const floats = new Float32Array(
          source.buffer,
          byteOffset,
          Math.floor((source.byteOffset + source.byteLength - byteOffset) / 4)
        );
        if (opensWithProjection(floats) && holdsViewport(floats, this.canvas)) {
          const entry = byCanvas.get(this.canvas) ?? { updates: 0, matrix: null };
          entry.matrix = viewMatrixOf(floats);
          entry.updates += 1;
          byCanvas.set(this.canvas, entry);
        }
      }
      return originalBufferSubData.call(this, target, dstOffset, source, srcOffset, ...rest);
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
