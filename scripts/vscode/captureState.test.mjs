/* global window */
// `window` is stubbed per test, as the probe sees it in a webview frame.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CAPTURE_STATE_OF_MESSAGE,
  remainingCaptureMs,
  forgetCaptureState,
  installCaptureStateProbe,
  readEditTiming,
  waitForCaptureSettled,
} from './captureState.mjs';
import { SCENE_LOAD_WAIT_MS } from '../visual/preview/appContract.mjs';
import { frameReading } from './frameReading.testkit.mjs';

const PROTOCOL = readFileSync(
  join(import.meta.dirname, '../../apps/textscene-vscode/src/protocol.ts'),
  'utf8'
);

const QUICK = { timeoutMs: 200, intervalMs: 1 };

describe('CAPTURE_STATE_OF_MESSAGE', () => {
  it('names only message types the webview protocol declares', () => {
    for (const type of Object.keys(CAPTURE_STATE_OF_MESSAGE)) expect(PROTOCOL).toContain(`type: '${type}'`);
  });
});

describe('installCaptureStateProbe', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('records the latest capture state the webview posts, and still posts it to the host', () => {
    vi.stubGlobal('window', new EventTarget());
    installCaptureStateProbe(CAPTURE_STATE_OF_MESSAGE);
    const postMessage = vi.fn();
    window.acquireVsCodeApi = () => ({ postMessage, getState: () => null });

    const api = window.acquireVsCodeApi();
    api.postMessage({ type: 'previewCapturePending' });
    api.postMessage({ type: 'previewCaptureReady' });

    expect(window.__previewCaptureState).toBe('ready');
    expect(postMessage).toHaveBeenCalledTimes(2);
  });

  it('records nothing for a message that is no capture state (edge case)', () => {
    vi.stubGlobal('window', new EventTarget());
    installCaptureStateProbe(CAPTURE_STATE_OF_MESSAGE);
    window.acquireVsCodeApi = () => ({ postMessage: () => {} });

    window.acquireVsCodeApi().postMessage({ type: 'log', level: 'info' });

    expect(window.__previewCaptureState).toBeNull();
  });

  it('records nothing for a type that names an inherited member (edge case)', () => {
    vi.stubGlobal('window', new EventTarget());
    installCaptureStateProbe(CAPTURE_STATE_OF_MESSAGE);
    window.acquireVsCodeApi = () => ({ postMessage: () => {} });

    window.acquireVsCodeApi().postMessage({ type: 'constructor' });

    expect(window.__previewCaptureState).toBeNull();
  });

  it('passes on the error of an API that refuses a second acquisition (error path)', () => {
    vi.stubGlobal('window', new EventTarget());
    installCaptureStateProbe(CAPTURE_STATE_OF_MESSAGE);
    window.acquireVsCodeApi = () => {
      throw new Error('An instance of the VS Code API has already been acquired');
    };

    expect(() => window.acquireVsCodeApi()).toThrow('already been acquired');
  });
});

/** A frame that runs what it evaluates against the stubbed `window`. */
const frameRunning = { evaluate: async (fn) => fn() };
const detached = { evaluate: async () => Promise.reject(new Error('frame detached')) };

describe('forgetCaptureState', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('clears the recorded state, so a wait reads only what the preview posts next', async () => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { __previewCaptureState: 'ready' }));

    await forgetCaptureState(frameRunning);

    expect(window.__previewCaptureState).toBeNull();
  });

  it('leaves a state that was never recorded cleared (edge case)', async () => {
    vi.stubGlobal('window', new EventTarget());

    await forgetCaptureState(frameRunning);

    expect(window.__previewCaptureState).toBeNull();
  });

  it('passes on the error of a frame that cannot be reached (error path)', async () => {
    await expect(forgetCaptureState(detached)).rejects.toThrow('frame detached');
  });
});

describe('disk edit timing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function preview() {
    let time = 100;
    vi.stubGlobal('window', new EventTarget());
    vi.spyOn(performance, 'now').mockImplementation(() => time);
    installCaptureStateProbe(CAPTURE_STATE_OF_MESSAGE);
    window.acquireVsCodeApi = () => ({ postMessage: vi.fn() });
    const api = window.acquireVsCodeApi();
    return {
      receive(type, at, path = 'res://mesh.tres', requestId = '1') {
        time = at;
        window.dispatchEvent(new MessageEvent('message', { data: { type, path, requestId } }));
      },
      post(type, at, path = 'res://mesh.tres', requestId = '1') {
        time = at;
        api.postMessage({ type, path, requestId });
      },
    };
  }

  it('counts a request sent synchronously by the first dependency change', async () => {
    const { receive, post } = preview();
    window.addEventListener('message', () => post('loadResource', 106));
    await forgetCaptureState(frameRunning);
    receive('resourceChanged', 103);
    const timing = await readEditTiming(frameRunning, 1, 1);
    expect(timing.resourceRequests).toBe(1);
    expect(timing.changedFileRequests).toBe(1);
    expect(timing.writeToMessage.maxMs).toBe(3);
  });

  it('observes the replacement document once even across consecutive saves', async () => {
    const { receive } = preview();
    const installedDocument = new EventTarget();
    window.addEventListener = installedDocument.addEventListener.bind(installedDocument);
    window.dispatchEvent = installedDocument.dispatchEvent.bind(installedDocument);
    await forgetCaptureState(frameRunning);
    await forgetCaptureState(frameRunning);
    receive('loadTscn', 132);
    expect((await readEditTiming(frameRunning, 1, 1)).sceneUpdates).toBe(1);
  });

  it('separates a scene update from the time its preview takes to become ready', async () => {
    const { receive, post } = preview();
    await forgetCaptureState(frameRunning);
    receive('loadTscn', 123);
    post('previewCapturePending', 128);
    post('previewCaptureReady', 154);
    post('previewCaptureReady', 300);
    expect(await readEditTiming(frameRunning, 4, 1)).toEqual({
      sceneUpdates: 1,
      resourceUpdates: 0,
      updatedFiles: 0,
      resourceRequests: 0,
      requestedFiles: 0,
      changedFileRequests: 0,
      updatesWhileLoading: 0,
      updateSpanMs: 0,
      writeMs: 1,
      writeToMessage: { minMs: 19, maxMs: 23 },
      messageToReadyMs: 31,
      writeToReady: { minMs: 50, maxMs: 54 },
    });
  });

  it('counts notifications and uses the settled ready signal after the last dependency change', async () => {
    const { receive, post } = preview();
    await forgetCaptureState(frameRunning);
    post('loadResource', 100);
    receive('resourceChanged', 101);
    post('loadResource', 102);
    post('previewCaptureReady', 111);
    receive('resourceChanged', 120);
    post('loadResource', 122, 'res://material.tres');
    post('loadResource', 128);
    post('previewCaptureReady', 135);
    post('previewCapturePending', 136);
    post('previewCaptureReady', 140);
    expect(await readEditTiming(frameRunning, 3, 0.5)).toEqual({
      sceneUpdates: 0,
      resourceUpdates: 2,
      updatedFiles: 1,
      resourceRequests: 3,
      requestedFiles: 2,
      changedFileRequests: 2,
      updatesWhileLoading: 1,
      updateSpanMs: 19,
      writeMs: 0.5,
      writeToMessage: { minMs: 0, maxMs: 1 },
      messageToReadyMs: 39,
      writeToReady: { minMs: 37, maxMs: 40 },
    });
  });

  it('tracks a request until its matching success or failure, even with two loads of one path', async () => {
    const { receive, post } = preview();
    await forgetCaptureState(frameRunning);
    receive('resourceChanged', 101);
    post('loadResource', 102);
    post('loadResource', 103, 'res://mesh.tres', '2');
    receive('resourceLoaded', 104);
    receive('resourceChanged', 106, 'res://light.tres');
    receive('resourceChanged', 109);
    receive('resourceLoadError', 110, undefined, '2');
    receive('resourceChanged', 112);
    post('previewCaptureReady', 115);
    const timing = await readEditTiming(frameRunning, 1, 1);
    expect(timing.updatesWhileLoading).toBe(1);
    expect(timing.updateSpanMs).toBe(11);
    expect(JSON.stringify(timing)).not.toContain('res://');
  });

  it('starts each edit empty and ignores stale or unrelated messages', async () => {
    const { receive, post } = preview();
    await forgetCaptureState(frameRunning);
    receive('loadTscn', 110);
    post('previewCaptureReady', 120);
    await forgetCaptureState(frameRunning);
    receive('resourceLoaded', 121);
    post('previewCaptureReady', 123);
    expect(await readEditTiming(frameRunning, 2, 1)).toEqual({
      sceneUpdates: 0,
      resourceUpdates: 0,
      updatedFiles: 0,
      resourceRequests: 0,
      requestedFiles: 0,
      changedFileRequests: 0,
      updatesWhileLoading: 0,
      updateSpanMs: null,
      writeMs: 1,
      writeToMessage: null,
      messageToReadyMs: null,
      writeToReady: null,
    });
  });

  it('leaves readiness unavailable after a failed render or a later update', async () => {
    const { receive, post } = preview();
    await forgetCaptureState(frameRunning);
    receive('resourceChanged', 110);
    post('previewCaptureReady', 115);
    post('previewCaptureUnavailable', 120);
    expect((await readEditTiming(frameRunning, 2, 1)).writeToReady).toBeNull();
    post('previewCaptureReady', 123);
    receive('loadTscn', 130);
    expect((await readEditTiming(frameRunning, 2, 1)).messageToReadyMs).toBeNull();
  });

  it('leaves no timing if the document was replaced', async () => {
    preview();
    expect(await readEditTiming(frameRunning, 1, 1)).toBeNull();
  });
});

describe('remainingCaptureMs', () => {
  const opening = { ...QUICK, opening: true };

  it('allows an initial draw to outlast the pixel check once the webview reports pending', () => {
    const elapsed = QUICK.timeoutMs + 1;
    expect(remainingCaptureMs('pending', opening, elapsed)).toBe(SCENE_LOAD_WAIT_MS - elapsed);
    expect(remainingCaptureMs('pending', QUICK, QUICK.timeoutMs - 1)).toBe(1);
    expect(remainingCaptureMs('pending', QUICK, elapsed)).toBe(0);
  });

  it('keeps the original deadline for a silent webview and stops on a failed viewport', () => {
    expect(remainingCaptureMs(null, opening, QUICK.timeoutMs - 1)).toBe(1);
    expect(remainingCaptureMs(undefined, opening, QUICK.timeoutMs - 1)).toBe(1);
    expect(remainingCaptureMs(null, opening, QUICK.timeoutMs)).toBe(0);
    expect(remainingCaptureMs(undefined, opening, QUICK.timeoutMs)).toBe(0);
    expect(remainingCaptureMs('unavailable', opening, 1)).toBe(0);
    expect(remainingCaptureMs('ready', opening, 1)).toBe(0);
  });

  it('ends a pending opening at the scene deadline even if the webview keeps posting', () => {
    expect(remainingCaptureMs('pending', opening, SCENE_LOAD_WAIT_MS - 1)).toBe(1);
    expect(remainingCaptureMs('pending', opening, SCENE_LOAD_WAIT_MS)).toBe(0);
    expect(remainingCaptureMs('pending', opening, SCENE_LOAD_WAIT_MS + 1)).toBe(0);
  });
});

describe('waitForCaptureSettled', () => {
  const opening = { ...QUICK, opening: true, intervalMs: QUICK.timeoutMs + 50 };

  it('waits past a ready message from an earlier version in a series of saves', async () => {
    const edit = { start: 10, ready: 45 };
    vi.stubGlobal('window', { __previewCaptureState: 'ready', __previewEdit: edit });
    try {
      const responses = [45, null, 60];
      const frame = {
        evaluate: async (read, lastWrite) => {
          edit.ready = responses.shift();
          return read(lastWrite);
        },
      };
      expect(await waitForCaptureSettled(frame, QUICK, 50)).toBe('ready');
      expect(responses).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('waits through pending until the preview reports ready', async () => {
    const frame = frameReading(['pending', 'pending', 'ready']);

    expect(await waitForCaptureSettled(frame, QUICK)).toBe('ready');
  });

  it('stops at unavailable, which ready never follows (error path)', async () => {
    const frame = frameReading(['pending', 'unavailable', 'ready']);

    expect(await waitForCaptureSettled(frame, QUICK)).toBe('unavailable');
  });

  it('answers the last state when the timeout ends first (edge case)', async () => {
    const frame = frameReading(['pending']);

    expect(await waitForCaptureSettled(frame, QUICK)).toBe('pending');
  });

  it.each([
    ['before the first report', QUICK, 1],
    ['after a pending opening outlasts the short deadline', opening, 2],
  ])('retries an unreadable frame %s', async (_when, poll, failedRead) => {
    let reads = 0;
    const frame = {
      evaluate: async () => {
        reads += 1;
        if (reads === failedRead) throw new Error('frame detached');
        return reads < failedRead ? 'pending' : 'ready';
      },
    };

    expect(await waitForCaptureSettled(frame, poll)).toBe('ready');
  });

  it('uses the short deadline when a new document reports no state after pending', async () => {
    const frame = frameReading(['pending', null, 'ready']);

    expect(await waitForCaptureSettled(frame, opening)).toBeNull();
  });

  it('ends at the short deadline if the opening frame is never readable', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] });
    try {
      const states = [];
      const capture = waitForCaptureSettled(detached, opening).then((state) => states.push(state));
      await vi.advanceTimersByTimeAsync(opening.timeoutMs - 1);
      expect(states).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(states).toEqual([null]);
      await capture;
    } finally {
      vi.useRealTimers();
    }
  });
});
