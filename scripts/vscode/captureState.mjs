/**
 * Reads the capture state the preview posts to its host, from outside the app: `ready` once the
 * active view has rendered the current scene and every resource and texture it uses has landed.
 * A gate waits for it before it settles the canvas, since two blank readbacks also match.
 */
/* global window */
// `window` exists only in the frames the init script is serialised into.

import { SCENE_LOAD_WAIT_MS } from '../visual/preview/appContract.mjs';
import { sleep } from './canvasReadback.mjs';

/**
 * The state each capture message names, keyed by the message `type` the webview posts
 * (`PreviewCapture*Message` in apps/textscene-vscode/src/protocol.ts).
 */
export const CAPTURE_STATE_OF_MESSAGE = {
  previewCaptureReady: 'ready',
  previewCapturePending: 'pending',
  previewCaptureUnavailable: 'unavailable',
};

/**
 * Installed before the webview's scripts run, with `CAPTURE_STATE_OF_MESSAGE` as its argument.
 * VS Code assigns `globalThis.acquireVsCodeApi` in the content frame before the bundle runs
 * (`webview/browser/pre/index.html`), so a setter wraps the API it hands out. Self-contained,
 * since `Function.prototype.toString` serialises it.
 */
export function installCaptureStateProbe(stateOfMessage) {
  window.__previewCaptureState = null;
  window.__previewCaptures = new Map();
  let acquireWrapped;
  Object.defineProperty(window, 'acquireVsCodeApi', {
    configurable: true,
    get: () => acquireWrapped,
    set(acquire) {
      acquireWrapped = () => {
        const api = acquire();
        // The provider can request the file synchronously in its own message listener.
        window.__observePreviewUpdate = ({ data }) => {
          const edit = window.__previewEdit;
          if (!edit) return;
          if (data?.type === 'resourceLoaded' || data?.type === 'resourceLoadError') {
            edit.files.pending.delete(data.requestId);
            return;
          }
          if (data?.type === 'loadTscn') edit.sceneUpdates++;
          else if (data?.type === 'resourceChanged') {
            edit.resourceUpdates++;
            edit.files.updated.add(data.path);
            for (const path of edit.files.pending.values()) {
              if (path !== data.path) continue;
              edit.updatesWhileLoading++;
              break;
            }
          } else return;
          const now = performance.now();
          edit.received ??= now;
          edit.updateSpanMs = now - edit.received;
          edit.ready = null;
        };
        window.addEventListener('message', window.__observePreviewUpdate, true);
        return Object.freeze({
          ...api,
          postMessage(message, transfer) {
            const edit = window.__previewEdit;
            if (edit && edit.received !== null && message?.type === 'loadResource') {
              edit.resourceRequests++;
              edit.files.requested.add(message.path);
              edit.files.pending.set(message.requestId, message.path);
              if (edit.files.updated.has(message.path)) edit.changedFileRequests++;
            }
            if (message?.type === 'previewCaptured' || message?.type === 'previewCaptureError') {
              window.__previewCaptures.set(message.requestId, message);
            }
            // `hasOwn`, not a bare lookup: a type such as `constructor` names an inherited member.
            if (Object.hasOwn(stateOfMessage, message?.type ?? '')) {
              const state = stateOfMessage[message.type];
              if (state !== window.__previewCaptureState) window.__recordPreviewCapture?.(state);
              window.__previewCaptureState = state;
              if (edit && edit.received !== null) {
                if (state === 'ready') edit.ready ??= performance.now();
                else edit.ready = null;
              }
            }
            return api.postMessage(message, transfer);
          },
        });
      };
    },
  });
}

/** Clears the recorded state, so a later wait reads only what the preview posts after this. */
export async function forgetCaptureState(frame) {
  await frame.evaluate(() => {
    window.__previewCaptureState = null;
    // Restore the same listener if VS Code replaced the document after installing the probe.
    if (window.__observePreviewUpdate) {
      window.addEventListener('message', window.__observePreviewUpdate, true);
    }
    window.__previewEdit = {
      sceneUpdates: 0,
      resourceUpdates: 0,
      resourceRequests: 0,
      changedFileRequests: 0,
      updatesWhileLoading: 0,
      updateSpanMs: null,
      files: { pending: new Map(), updated: new Set(), requested: new Set() },
      received: null,
      ready: null,
      start: performance.now(),
    };
  });
}

/** The round trip bounds the gap from the webview mark to the file write on the driver's clock. */
export async function readEditTiming(frame, roundTripMs, writeMs, includeMark = false) {
  const edit = await frame.evaluate(() => {
    if (!window.__previewEdit) return null;
    const { files, ...events } = window.__previewEdit;
    return { ...events, updatedFiles: files.updated.size, requestedFiles: files.requested.size };
  });
  if (!edit) return null;
  const { start, received, ready, ...counts } = edit;
  function fromWrite(time) {
    if (time === null) return null;
    const maxMs = time - start;
    return { minMs: Math.max(0, maxMs - roundTripMs), maxMs };
  }
  return {
    ...counts,
    ...(includeMark && { startMs: start, roundTripMs }),
    writeMs,
    writeToMessage: fromWrite(received),
    messageToReadyMs: ready === null ? null : ready - received,
    writeToReady: fromWrite(ready),
  };
}

/** `unavailable` means the viewport crashed, so waiting longer for `ready` only spends the timeout. */
const SETTLED_STATES = new Set(['ready', 'unavailable']);

// A cold shader can take longer to draw than the wait for two equal readbacks.
export function remainingCaptureMs(state, poll, elapsedMs) {
  if (SETTLED_STATES.has(state)) return 0;
  const pending = poll.opening && state === 'pending';
  const limit = pending ? Math.max(SCENE_LOAD_WAIT_MS, poll.timeoutMs) : poll.timeoutMs;
  return Math.max(0, limit - elapsedMs);
}

/** Waits for a settled capture and returns the last state the preview posted. */
export async function waitForCaptureSettled(frame, poll, lastWriteMs) {
  const started = performance.now();
  let state = null;
  let observed = null;
  const remaining = () => remainingCaptureMs(observed, poll, performance.now() - started);
  while (remaining() > 0) {
    observed = await frame
      .evaluate((lastWrite) => {
        const current = window.__previewCaptureState ?? null;
        if (current !== 'ready' || lastWrite === undefined) return current;
        // A ready message from an earlier save can still be visible before the next notification.
        const edit = window.__previewEdit;
        return edit?.ready != null && edit.ready - edit.start >= lastWrite ? current : 'pending';
      }, lastWriteMs)
      .catch(() => undefined);
    // If the frame is unreadable, keep the last report for diagnostics and use the shorter limit.
    if (observed !== undefined) state = observed;
    const wait = Math.min(remaining(), poll.intervalMs);
    if (wait > 0) await sleep(wait);
  }
  return state;
}
