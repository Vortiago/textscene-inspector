/**
 * Drives the running workbench: it finds its page, runs palette commands, opens files, reaches
 * into a preview webview and waits for our previewer's canvas to paint. It uses the keyboard and
 * the command palette, since a mouse-driven menu would appear in the shot.
 */
/* global document */ // `document` appears only inside frame.evaluate() callbacks, which run in the browser.

// Workbench parts by their stable ids, not by class: `.part.sidebar` also matches a hidden part,
// so a visibility test against it answers for the wrong element.
const SIDE_BAR = '[id="workbench.parts.sidebar"]';
const STATUS_BAR = '[id="workbench.parts.statusbar"]';
export const EDITOR_PART = '[id="workbench.parts.editor"]';

import { sleep } from './platform.mjs';
import { OUT } from './paths.mjs';
import { isSizedCanvas } from '../../../vscode/canvasSize.mjs';

/** The workbench page of a CDP-connected dev-host, focused and (optionally) logging. */
export async function workbenchPage(browser) {
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => /workbench/.test(p.url())) ?? ctx.pages()[0];
  await page.bringToFront().catch(() => {});
  if (process.env.VSC_DEBUG) {
    const attach = (p) => {
      p.on('console', (m) => {
        const t = m.text();
        if (
          /error|fail|glb|resource|scene|not text|denied|csp|worker/i.test(t) &&
          !/Extension Host|lock file|SSE_PORT/.test(t)
        )
          console.log('  [console]', t.slice(0, 240));
      });
      p.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 240)));
    };
    ctx.on('page', attach);
    ctx.pages().forEach(attach);
  }
  return page;
}

/**
 * Moves keyboard focus from a preview webview back to the workbench. VS Code's keybinding service
 * sees no key pressed inside the webview iframe, so the palette stops opening and each command
 * silently does nothing. A click in the middle of the status bar changes no state.
 */
async function focusWorkbench(page) {
  const box = await page
    .locator(STATUS_BAR)
    .first()
    .boundingBox()
    .catch(() => null);
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(200);
}

/** Run a command-palette command by its visible label. */
export async function palette(page, label) {
  await focusWorkbench(page);
  await page.keyboard.press('Escape'); // Dismisses a stray menu or notification.
  await sleep(150);
  await page.keyboard.press('Control+Shift+P');
  await sleep(500);
  await page.keyboard.type(label, { delay: 8 });
  await sleep(800); // Lets the fuzzy filter settle on the top match.
  await page.keyboard.press('Enter');
  await sleep(700);
}

/** Opens a workspace file through Quick Open. */
async function openFile(page, relPath) {
  await focusWorkbench(page);
  await page.keyboard.press('Escape');
  await sleep(150);
  await page.keyboard.press('Control+P');
  await sleep(500);
  await page.keyboard.type(relPath, { delay: 8 });
  await sleep(900);
  await page.keyboard.press('Enter');
  await sleep(900);
}

const closeAllEditors = (page) => palette(page, 'View: Close All Editors');
const openPreview = (page) => palette(page, 'TextScene: Open Preview to the Side');
/** The preview's tab first: "Close Editors in Other Groups" acts on the active group. */
async function soloPreview(page, file) {
  await previewTab(page, file).click({ timeout: 5000 });
  await palette(page, 'View: Close Editors in Other Groups');
}

/**
 * Gives the preview group `fraction` of the editor area by dragging the sash, as a reader would.
 * A shot with the source beside the preview wants the desktop shell, and an even split of the
 * 1440px window, which cannot be resized (`seedUserData`), falls under its 768px stacking width.
 */
async function widenPreview(page, fraction) {
  const editor = await page.locator(EDITOR_PART).first().boundingBox();
  const sash = page.locator(`${EDITOR_PART} .monaco-sash.vertical`).first();
  const box = await sash.boundingBox().catch(() => null);
  if (!editor || !box) return; // A single group has no sash to drag.
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(editor.x + editor.width * (1 - fraction), y, { steps: 12 });
  await page.mouse.up();
  await sleep(1200); // Webview relayout.
}

/**
 * Close one editor tab by its exact label.
 *
 * `View: Close Editor` acts on whichever editor the workbench thinks is active,
 * which is not reliably the one a recipe just opened. Naming the tab is exact,
 * so `unit-box-mesh.tscn` never takes `Preview: unit-box-mesh.tscn` with it.
 */
async function closeTab(page, label) {
  const tab = page.locator(`.tab:has(.label-name:text-is("${label}"))`).first();
  await tab.waitFor({ state: 'visible', timeout: 10000 });
  // A middle click, not the close button: the button shows only under a hover the click can lose.
  await tab.click({ button: 'middle' });
  await sleep(800);
}

/** Show or hide the Explorer side bar, whichever the shot needs. */
async function setSideBar(page, visible) {
  // Width, not `isVisible`: a hidden part stays in the DOM with a zero-width box.
  const box = await page
    .locator(SIDE_BAR)
    .first()
    .boundingBox()
    .catch(() => null);
  const shown = Boolean(box && box.width > 0);
  if (shown === visible) return;
  await palette(page, 'View: Toggle Primary Side Bar Visibility');
  await sleep(700); // part relayout
}

/** Clicks a tab of the preview's dock by its exact label, since a loose match also hits toolbar buttons. */
export async function openTab(frame, label) {
  await frame.locator(`[role="tab"]:text-is("${label}")`).click();
}

/** Every frame currently carrying the previewer's React root. */
async function previewFrames(page) {
  const found = [];
  for (const frame of page.frames()) {
    const has = await frame.evaluate(() => Boolean(document.getElementById('r3f-root'))).catch(() => false); // cross-origin / detached frame
    if (has) found.push(frame);
  }
  return found;
}

/**
 * The preview frame whose scene tree holds `nodeName`.
 *
 * Frames are addressed by CONTENT, never by their order in `page.frames()`:
 * that order follows attach time, so the two-panel shots would pick left and
 * right at random and the captions would be wrong half the time.
 */
export async function frameShowing(page, nodeName) {
  for (const frame of await previewFrames(page)) {
    await expandTree(frame); // a collapsed row is not in the DOM to match against
    const has = await frame
      .evaluate(
        (n) => Boolean(document.querySelector(`[data-node-path$="/${n}"], [data-node-path="${n}"]`)),
        nodeName
      )
      .catch(() => false);
    if (has) return frame;
  }
  throw new Error(`no preview frame showing a node named "${nodeName}"`);
}

/** Expand the scene tree in every open preview, so each shot shows its hierarchy. */
export async function expandAllTrees(page) {
  for (const frame of await previewFrames(page)) await expandTree(frame);
}

/** Expand every scene-tree row, so a deep node is reachable and the shot shows the hierarchy. */
async function expandTree(frame) {
  await frame.evaluate(() => document.querySelector('[aria-label="Expand all"]')?.click());
  await sleep(600);
}

/** Click a scene-tree row by its node path (`Root/Box`), selecting it. */
export async function selectNode(frame, nodePath) {
  await expandTree(frame);
  const clicked = await frame.evaluate((p) => {
    const row = document.querySelector(`[data-node-path="${p}"] [role="treeitem"]`);
    if (!row) return false;
    row.click();
    return true;
  }, nodePath);
  if (!clicked) throw new Error(`no scene-tree row at "${nodePath}"`);
  await sleep(900); // details panel repaint
}

/** A source closed before its preview paints takes the preview with it, so each close waits for this. */
async function waitForCanvas(page, count = 1, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const canvases = await Promise.all(page.frames().map(previewCanvasSize));
    if (canvases.filter((size) => size && isSizedCanvas(size)).length >= count) return true;
    await sleep(500);
  }
  return false;
}

/** The size of a preview frame's canvas, or null for a frame with none, another frame or a detached one. */
function previewCanvasSize(frame) {
  return frame
    .evaluate(() => {
      const canvas = document.getElementById('r3f-root') && document.querySelector('canvas');
      return canvas ? { width: canvas.width, height: canvas.height } : null;
    })
    .catch(() => null);
}

const previewTab = (page, file) =>
  page.locator(`.tab:has(.label-name:text-is("Preview: ${file.split('/').pop()}"))`).first();

/**
 * Open a scene's preview and leave the editor area in the requested shape.
 *
 * `split` keeps the .tscn source beside the webview (the flows whose subject is
 * the source-to-preview pairing); the default closes it so the webview fills
 * the window.
 */
export async function openScenePreview(page, file, { split = false, sideBar = true, previewShare = 0 } = {}) {
  await setSideBar(page, sideBar);
  await closeAllEditors(page);
  await openFile(page, file);
  await openPreview(page);
  let painted = await waitForCanvas(page);
  if (!painted) {
    // Cold-start race: on the FIRST .tscn the extension may still be
    // activating when the preview command runs, so it no-ops and the editor
    // stays on the welcome page. Retry once now that activation has completed.
    console.log('[vscode]   no canvas yet — retrying preview after activation…');
    await openFile(page, file);
    await openPreview(page);
    painted = await waitForCanvas(page);
  }
  if (painted && !split) {
    await soloPreview(page, file);
    painted = await waitForCanvas(page);
  }
  if (previewShare) await widenPreview(page, previewShare);
  return painted;
}

/** Opens a scene's source alone, with no preview and no side bar, for a shot of an editor feature. */
export async function openSource(page, file) {
  await setSideBar(page, false);
  await closeAllEditors(page);
  await openFile(page, file);
}

/**
 * Two previews side by side, one per scene, with no .tscn source left over.
 *
 * Built by opening each scene's preview in turn and closing only its own
 * source: "Close Editors in Other Groups" would take the first preview with it.
 * The files must already hold the bytes the shot wants.
 */
export async function twoPreviews(page, leftFile, rightFile) {
  // Two webviews split a 1440px window into panels narrow enough that the
  // Explorer's width is the difference between a readable tree and a cramped one.
  await setSideBar(page, false);
  await closeAllEditors(page);
  for (const [i, file] of [leftFile, rightFile].entries()) {
    await openFile(page, file);
    await openPreview(page);
    if (!(await waitForCanvas(page, i + 1))) return false;
    // Close the source by NAME, not by "the active editor": the preview it just
    // opened is what the workbench considers active, and closing that would
    // leave the .tscn text in the shot instead of the panel.
    await closeTab(page, file);
  }
  // Again after the last close, which can still take a preview with it.
  const painted = await waitForCanvas(page, 2);
  await expandAllTrees(page);
  return painted;
}

/** Settle: GLBs + textures stream over the webview base64 bridge after first paint. */
export const settle = (ms = 9000) => sleep(ms);

/** Write the window to `<key>.png`, reporting whether a canvas ever painted. */
export async function shoot(page, key, painted) {
  const path = `${OUT}/${key}.png`;
  await page.screenshot({ path });
  console.log(`[vscode]   ${painted ? 'canvas painted' : 'TIMEOUT (no canvas)'} → ${path}`);
}
