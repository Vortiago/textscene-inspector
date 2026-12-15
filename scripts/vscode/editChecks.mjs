import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import path from 'node:path';
import { diffMask } from './pixels.mjs';
import { describeFailedRequests } from '../visual/preview/pageDiagnostics.mjs';

export class GateResults {
  constructor() {
    this.failures = [];
    this.edits = [];
  }

  check(condition, message) {
    if (!condition) this.failures.push(message);
  }

  get ok() {
    return this.failures.length === 0;
  }
}

/** A blocked data URL can echo the entire image in one violation. */
export function brief(value, limit = 200) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}… (+${text.length - limit} chars)` : text;
}

/** A failed request with its url cut by `brief`, so a long url leaves room for the rest of the line. */
function briefUrl(request) {
  return { ...request, url: brief(request.url) };
}

/** Assertions every run must satisfy, whatever the scene paints. */
export function checkRun(gate, label, report) {
  const where = `[${label}]`;

  // A failed WebGL context also reads back zero ink, so check the canvas first.
  gate.check(report.openedVia, `${where} the preview command never opened a panel`);
  gate.check(report.sizedCanvas === true, `${where} the webview never produced a sized canvas`);
  gate.check(
    report.captureState === 'ready',
    `${where} the preview never reported its capture ready, last state: ${report.captureState}`
  );
  gate.check(
    report.canvasStable === true,
    `${where} the canvas never settled: two consecutive readbacks were still different`
  );
  gate.check(
    !report.canvasReadback?.error,
    `${where} canvas readback failed: ${report.canvasReadback?.error}`
  );

  const webview = report.webview;
  gate.check(
    webview.cspViolations.length === 0,
    `${where} ${webview.cspViolations.length} CSP violation(s) inside the preview: ` +
      webview.cspViolations
        .slice(0, 3)
        .map((entry) => brief(entry.text ?? entry))
        .join(' | ')
  );
  gate.check(
    webview.failedRequests.length === 0,
    `${where} failed request(s) from the preview: ${describeFailedRequests(webview.failedRequests.map(briefUrl))}`
  );
  gate.check(
    webview.consoleErrors.length === 0,
    `${where} ${webview.consoleErrors.length} console error(s) from the preview: ` +
      webview.consoleErrors
        .slice(0, 3)
        .map((entry) => brief(entry.text))
        .join(' | ')
  );
  gate.check(
    webview.offendingHosts.length === 0,
    `${where} the preview talked to ${webview.offendingHosts.join(', ')} — it must load ` +
      "everything from VS Code's local resource origin and the bundle itself"
  );
}

export function checkEdit(gate, label, edit) {
  const lastWrite = edit?.timing?.writeOffsetsMs?.at(-1);
  if (lastWrite !== undefined) {
    gate.check(
      edit.timing.writeToReady?.maxMs >= lastWrite,
      `[${label}] the preview never reported ready after the last write`
    );
  }
  gate.check(edit?.changed === true, `[${label}] the canvas never changed after the disk edit`);
  gate.check(
    edit?.captureState === 'ready',
    `[${label}] the preview never reported its capture ready after the edit, last state: ${edit?.captureState}`
  );
  gate.check(edit?.stable === true, `[${label}] the canvas never settled after the edit`);
  gate.check(
    Number.isFinite(edit?.timing?.messageToReadyMs),
    `[${label}] missing a scene or resource notification followed by a ready preview`
  );
  const record = {
    label,
    changed: edit?.changed ?? false,
    stable: edit?.stable ?? false,
    captureState: edit?.captureState ?? null,
    width: edit?.canvasReadback?.width ?? null,
    height: edit?.canvasReadback?.height ?? null,
    sha256: edit?.sha256 ?? null,
    timing: edit?.timing ?? null,
    freshDiffPixels: null,
  };
  gate.edits.push(record);
  return record;
}

export function checkHotReload(gate, label, hotReload, fresh, edit = hotReload.edit) {
  const record = checkEdit(gate, label, edit);
  checkEditPixels(gate, label, hotReload, fresh, edit, record);
}

/** @canonical verify an edit changed pixels and matches a fresh render in the same host */
export function checkEditPixels(gate, label, hotReload, fresh, edit, record) {
  if (!edit?.canvasPath || !hotReload.canvasPath || !fresh.canvasPath) {
    gate.check(false, `[${label}] no before, edited or fresh canvas to compare`);
    return;
  }
  const freshPng = readFileSync(fresh.canvasPath);
  let diff;
  let before;
  try {
    diff = diffMask(readFileSync(edit.canvasPath), freshPng, 0);
    before = diffMask(readFileSync(hotReload.canvasPath), freshPng, 0);
  } catch (error) {
    gate.check(false, `[${label}] ${error.message}`);
    return;
  }
  record.freshDiffPixels = diff.diffPixels;
  gate.check(
    before.diffPixels > 0,
    `[${label}] the initial canvas matches the fresh edit. The scene never drew or the edit changes nothing`
  );
  gate.check(
    diff.diffPixels === 0,
    `[${label}] the hot-reloaded canvas differs from a cold render of the edit in ${diff.diffPixels} ` +
      `pixel(s), within ${JSON.stringify(diff.bbox)}`
  );
}

/** Use the same wide preview layout and settle signal for each live and fresh capture. */
export function editCaptureOptions(settings) {
  return {
    settle: 0,
    preserveBuffer: true,
    prepareLayout: false,
    split: true,
    screenshots: true,
    keepOpen: 0,
    settings: {
      'workbench.secondarySideBar.defaultVisibility': 'hidden',
      'workbench.activityBar.location': 'hidden',
      'workbench.statusBar.visible': false,
      ...settings,
    },
  };
}

export function editorRecording(gate, { binary, browser, build }) {
  return {
    passed: gate.ok,
    vscodeBuild: path.basename(path.dirname(binary)),
    node: process.version,
    cpu: cpus()[0]?.model,
    browser,
    extensionSha256: build.extensionSha256,
    bundleSha256: build.bundleSha256,
    edits: gate.edits,
  };
}
