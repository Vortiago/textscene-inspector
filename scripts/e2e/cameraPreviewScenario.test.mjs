import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLEAN_LOAD, fakeGate } from './gate.testkit.mjs';
import { checkCameraPreview, switchView } from './cameraPreviewScenario.mjs';

const EDITOR = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));
const PREVIEW = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0.5));
const MOVED = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0.25));

/** What a healthy app measures: the preview holds still, and the editor view comes back. */
function passingRun() {
  return {
    editor: EDITOR,
    preview: PREVIEW,
    previewAfterNavigation: PREVIEW,
    selectedInPreview: ['Root/LabelSideCam'],
    editorAfterPreview: EDITOR,
    selectedAfterPreview: ['Root/Box'],
    previewAgain: PREVIEW,
    editorAfterReset: EDITOR,
    editorAfterOrbitReset: EDITOR,
    freelook: { isPressedAfterClick: true, isPressedAfterEscape: false },
    diagnostics: CLEAN_LOAD,
  };
}

function failuresOf(run) {
  const gate = fakeGate();
  checkCameraPreview(gate, run);
  return gate.failures;
}

describe('checkCameraPreview', () => {
  it('passes a run whose preview holds still and whose editor view comes back', () => {
    expect(failuresOf(passingRun())).toEqual([]);
  });

  it('fails when the probe captured nothing', () => {
    expect(failuresOf({ ...passingRun(), editor: null }).join('\n')).toMatch(/never captured an upload/);
  });

  it('fails when navigation moves the previewed camera', () => {
    expect(failuresOf({ ...passingRun(), previewAfterNavigation: MOVED }).join('\n')).toMatch(
      /navigation moved the previewed Camera3D/
    );
  });

  it('fails when ending the preview keeps the scene camera on screen', () => {
    expect(failuresOf({ ...passingRun(), editorAfterPreview: PREVIEW }).join('\n')).toMatch(
      /did not restore the editor camera/
    );
  });

  it('fails when a second preview shows a moved pose', () => {
    expect(failuresOf({ ...passingRun(), previewAgain: MOVED }).join('\n')).toMatch(/a second preview/);
  });

  it('fails when Reset Camera keeps the preview on screen', () => {
    expect(failuresOf({ ...passingRun(), editorAfterReset: PREVIEW }).join('\n')).toMatch(
      /Reset Camera left the preview/
    );
  });

  it('fails when Reset Camera leaves an orbit on screen', () => {
    expect(failuresOf({ ...passingRun(), editorAfterOrbitReset: MOVED }).join('\n')).toMatch(
      /Reset Camera left the orbit on screen/
    );
  });

  it('fails when a click in the preview picks a node', () => {
    expect(failuresOf({ ...passingRun(), selectedInPreview: ['Root/Box'] })).toEqual([
      '[camera preview] a click in the preview selects [Root/Box], expected [Root/LabelSideCam]',
    ]);
  });

  it('fails when a click after the preview picks nothing', () => {
    expect(failuresOf({ ...passingRun(), selectedAfterPreview: ['Root/LabelSideCam'] })).toEqual([
      '[camera preview] a click on the box after the preview selects [Root/LabelSideCam], expected [Root/Box]',
    ]);
  });

  it('fails when a click on Freelook leaves it unpressed', () => {
    const freelook = { isPressedAfterClick: false, isPressedAfterEscape: false };
    expect(failuresOf({ ...passingRun(), freelook })).toEqual([
      '[camera preview] a click on Freelook did not press it',
    ]);
  });

  it('fails when Escape leaves Freelook pressed', () => {
    const freelook = { isPressedAfterClick: true, isPressedAfterEscape: true };
    expect(failuresOf({ ...passingRun(), freelook })).toEqual([
      '[camera preview] Escape left Freelook pressed',
    ]);
  });
});

/** A page whose probe reads `matrixAt(ms)`, on a clock that only `waitForTimeout` moves. */
function pageShowing(matrixAt) {
  vi.useFakeTimers();
  const start = Date.now();
  return {
    evaluate: async () => ({ matrix: matrixAt(Date.now() - start) }),
    workers: () => [],
    waitForTimeout: async (ms) => vi.setSystemTime(Date.now() + ms),
  };
}

describe('switchView', () => {
  afterEach(() => vi.useRealTimers());

  it('answers the first view that differs from the one before the step', async () => {
    const page = pageShowing((ms) => (ms < 200 ? EDITOR : PREVIEW));

    expect(await switchView(page, async () => {}, 'the preview')).toEqual(PREVIEW);
  });

  it('throws when the step draws no other view, which an equal view after it would hide', async () => {
    const page = pageShowing(() => EDITOR);

    await expect(switchView(page, async () => {}, 'Reset Camera')).rejects.toThrow(
      'Reset Camera: expected a view matrix other than the one before it within 5000 ms, got none'
    );
  });
});
