import { hash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fixtureFileUrl } from '../../apps/textscene-web/src/corpusRoot.ts';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
import { SCENE_LOAD_STATUS_TESTID, TEXTURE_WORK_STATUS_TESTID } from '../visual/preview/appContract.mjs';
import { errorReport, installStyle, loggedErrors, paintedOutChromeCss } from '../visual/previewServer.mjs';

const root = 'games/replay';
const relative = (workspace, file) => path.relative(workspace, file).split(path.sep).join('/');

// The previewer opens each unlisted game as its own project. A URL can select only a staged file.
export async function serveProject(page, workspace) {
  const files = new Map();
  const listing = Object.create(null);
  for (const entry of readdirSync(workspace, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const key = root + '/' + relative(workspace, file);
    const folder = path.posix.dirname(key);
    (listing[folder] ??= []).push(entry.name + (entry.isDirectory() ? '/' : ''));
    if (entry.isFile()) files.set(fixtureFileUrl(key), file);
  }
  await page.route('**/fixtures-listing.json', (route) => route.fulfill({ json: listing }));
  await page.route('**/fixtures/**', (route) => {
    const file = files.get(new URL(route.request().url()).pathname);
    if (file) return route.fulfill({ body: readFileSync(file), contentType: 'application/octet-stream' });
    return route.fulfill({ body: '', contentType: 'text/html' });
  });
}

async function deliver(page, workspace, scene, step) {
  const target = step.file === scene ? null : 'res://' + relative(workspace, step.file);
  const saves = [...step.before, step].map(({ contents, waitMs }) => ({
    base64: contents.toString('base64'),
    waitMs,
  }));
  return page.evaluateHandle(
    async ({ target, saves, statusIds }) => {
      const preview = globalThis.textscene;
      if (target && typeof preview.uploadResource !== 'function')
        throw new Error(
          `Editing ${target} requires a web build with textscene.uploadResource. ` +
            'For older builds generate a root scene plan with jobPlan.mjs --pool 4.'
        );
      const data = saves.map(({ base64, waitMs }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const value = target ? new File([bytes], target.split('/').at(-1)) : new TextDecoder().decode(bytes);
        return { value, waitMs };
      });
      const starts = [];
      const applyMs = [];
      const selector = statusIds.map((id) => `[data-testid="${id}"]`).join(',');
      const pending = () => globalThis.document.querySelector(selector);
      let statusClearMs = null;
      // Inspect removals too. A whole wave can start and finish in one mutation batch.
      const removedStatus = ({ removedNodes, oldValue }) =>
        statusIds.includes(oldValue) ||
        [...removedNodes].some(
          (node) => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector))
        );
      const observer = new globalThis.MutationObserver((records) => {
        if (records.some(removedStatus) && !pending()) statusClearMs = performance.now() - starts[0];
      });
      for (const [i, { value, waitMs }] of data.entries()) {
        // A wave still pending across writes counts. One already over cannot belong to the final save.
        if (i === data.length - 1)
          observer.observe(globalThis.document.documentElement, {
            subtree: true,
            childList: true,
            attributeFilter: ['data-testid'],
            attributeOldValue: true,
          });
        const start = performance.now();
        starts.push(start);
        if (target) preview.uploadResource(target, value);
        else preview.scene.setSource(value);
        applyMs.push(performance.now() - start);
        if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      return () => {
        const screenshotMs = performance.now() - starts[0];
        observer.disconnect();
        return {
          startMs: starts[0],
          writeOffsetsMs: starts.map((ms) => ms - starts[0]),
          applyMs,
          statusClearMs: pending() ? null : statusClearMs,
          screenshotMs,
        };
      };
    },
    { target, saves, statusIds: [SCENE_LOAD_STATUS_TESTID, TEXTURE_WORK_STATUS_TESTID] }
  );
}

export async function driveWeb(browser, baseUrl, { workspace, scene, edit, outDir, initScripts, onSettled }) {
  mkdirSync(outDir);
  const options = {
    fixture: root + '/' + relative(workspace, scene),
    label: 'web replay',
    initScripts: [...initScripts, [installStyle, paintedOutChromeCss({ canvas2D: true })]],
    beforeNavigation: (page) => serveProject(page, workspace),
  };
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, options);
  try {
    async function picture(name, clock) {
      let image, timing;
      try {
        image = await shootCanvas(page, name);
      } finally {
        if (clock) {
          timing = await clock.evaluate((finish) => finish());
          await clock.dispose();
        }
      }
      const canvasPath = path.join(outDir, name + '.png');
      writeFileSync(canvasPath, image);
      await onSettled(page, canvasPath);
      return { canvasPath, timing, sha256: hash('sha256', image) };
    }
    const opening = await picture('opening');
    let previous = opening;
    const edits = [];
    for (const step of edit ?? []) {
      const clock = await deliver(page, workspace, scene, step);
      const next = await picture('save-' + (edits.length + 1), clock);
      const { width, height } = await page
        .locator('canvas')
        .evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
      edits.push({
        label: step.label,
        canvasPath: next.canvasPath,
        width,
        height,
        timing: next.timing,
        sha256: { before: previous.sha256, contents: hash('sha256', step.contents), after: next.sha256 },
      });
      previous = next;
    }
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return {
      browser: browser.version(),
      viewport: page.viewportSize(),
      canvasPath: opening.canvasPath,
      edits,
    };
  } finally {
    await context.close();
  }
}
