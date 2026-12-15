import { hash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fixtureFileUrl } from '../../apps/textscene-web/src/corpusRoot.ts';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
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
  return page.evaluate(
    async ({ target, saves }) => {
      const preview = globalThis.textscene;
      const data = saves.map(({ base64, waitMs }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const value = target ? new File([bytes], target.split('/').at(-1)) : new TextDecoder().decode(bytes);
        return { value, waitMs };
      });
      const starts = [];
      const applyMs = [];
      for (const { value, waitMs } of data) {
        const start = performance.now();
        starts.push(start);
        if (target) preview.uploadResource(target, value);
        else preview.scene.setSource(value);
        applyMs.push(performance.now() - start);
        if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      return { startMs: starts[0], writeOffsetsMs: starts.map((ms) => ms - starts[0]), applyMs };
    },
    { target, saves }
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
    async function picture(name) {
      const image = await shootCanvas(page, name);
      const atMs = await page.evaluate(() => performance.now());
      const canvasPath = path.join(outDir, name + '.png');
      writeFileSync(canvasPath, image);
      await onSettled(page, canvasPath);
      return { canvasPath, atMs, sha256: hash('sha256', image) };
    }
    const opening = await picture('opening');
    let previous = opening;
    const edits = [];
    for (const step of edit ?? []) {
      const timing = await deliver(page, workspace, scene, step);
      const next = await picture('save-' + (edits.length + 1));
      const { width, height } = await page
        .locator('canvas')
        .evaluate((canvas) => ({ width: canvas.width, height: canvas.height }));
      edits.push({
        label: step.label,
        canvasPath: next.canvasPath,
        width,
        height,
        timing: { ...timing, screenshotMs: next.atMs - timing.startMs },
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
