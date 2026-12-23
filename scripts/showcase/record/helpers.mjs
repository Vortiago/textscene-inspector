/**
 * The interaction primitives a showcase scenario receives as `helpers`. Each drives the real
 * control a viewer uses (the command palette, a tree row, an inspector button). A boolean helper
 * returns false on a missing or covered control, which shortens the clip instead of failing it.
 */

import { CANVAS_2D_TESTIDS, FIT_QUIESCENCE_MS, viewStillOpening } from '../../visual/previewServer.mjs';

// Fail-fast actionability budget, applied context-wide in recordShowcase and
// reused by every explicit helper wait so the policy is tuned in one place.
export const ACTION_TIMEOUT_MS = 5000;

/** The 2D stage loads on demand, which outlasts an action on a host that draws in software. */
const VIEW_MOUNT_MS = 15000;

/** Best-effort click for the boolean helpers: false instead of a thrown timeout. */
async function tryClick(locator, timeout = ACTION_TIMEOUT_MS) {
  try {
    await locator.click({ timeout });
    return true;
  } catch {
    return false;
  }
}

/**
 * Drag across the 3D canvas to orbit the camera. Middle button, because the
 * viewport navigates like Godot's editor: left-drag selects and never orbits.
 */
export async function orbit(page, { dx = 230, dy = 35, steps = 55 } = {}) {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) return;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: 'middle' });
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(cx + (dx * i) / steps, cy + Math.sin(i / 6) * dy);
    await page.waitForTimeout(25);
  }
  await page.mouse.up({ button: 'middle' });
}

/**
 * Switches scenes in the command-palette scene switcher: it opens the scene chip, filters by the
 * fixture's label, clicks the matching row and settles. `_verify.mjs` uses it too.
 */
export async function selectScene(page, label) {
  await page.locator('button[aria-haspopup="dialog"]').first().click();
  const search = page.getByLabel(/filter built-in scenes/i);
  await search.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT_MS });
  await search.fill(label);
  await page.waitForTimeout(150); // filter settle
  // The palette's tree view has no Enter-to-select; click the matching row.
  await page.locator('[role="dialog"]').getByText(label, { exact: true }).first().click();
  await page.locator('[role="dialog"]').waitFor({ state: 'detached', timeout: ACTION_TIMEOUT_MS });
  await awaitOpenedScene(page);
}

/** Waits until the view draws the whole scene it opened, so no clip shows the loading screen. */
export async function awaitOpenedScene(page) {
  const reason = await viewStillOpening(page);
  if (reason) throw new Error(reason);
  await page.waitForTimeout(FIT_QUIESCENCE_MS);
}

/** Clicks the control that switches to the 2D view. A clip whose view never mounts fails. */
export async function open2DView(page, control) {
  await control.click();
  await page.getByTestId(CANVAS_2D_TESTIDS.stage).waitFor({ timeout: VIEW_MOUNT_MS });
}

/** Expands every collapsed tree row, so deep nodes such as cameras are reachable. */
export async function expandTree(page) {
  for (let i = 0; i < 60; i++) {
    const collapsed = page.locator('[aria-label="Expand"]');
    if ((await collapsed.count()) === 0) break;
    if (!(await tryClick(collapsed.first()))) break;
    await page.waitForTimeout(120);
  }
}

/** Click a scene-tree row to select it. Target by node path, or by type badge. */
export async function clickNode(page, { path, type } = {}) {
  const sel = path
    ? `[data-node-path="${path}"]`
    : type
      ? `[data-node-path]:has(span[title="${type}"])`
      : '[data-node-path]';
  const row = page.locator(`${sel} >> [role="treeitem"]`).first();
  if ((await row.count()) === 0) return false;
  if (!(await tryClick(row))) return false;
  await page.waitForTimeout(400);
  return true;
}

/** Return the data-node-path of every Camera3D row in the tree (post-expand). */
export async function cameraNodePaths(page) {
  return page
    .locator('[data-node-path]:has(span[title="Camera3D"])')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-node-path')).filter(Boolean));
}

/** Check the inspector's Preview checkbox if the selected node is a Camera3D. */
export async function previewCamera(page) {
  const checkbox = page.getByRole('checkbox', { name: 'Preview' });
  if ((await checkbox.count()) === 0) return false;
  if (!(await tryClick(checkbox.first()))) return false;
  await page.waitForTimeout(1300); // hold on this camera's POV
  return true;
}

/** End any camera preview (toolbar Reset Camera). */
export async function resetCamera(page) {
  const btn = page.getByRole('button', { name: /reset camera/i });
  if ((await btn.count()) === 0) return false;
  // Best-effort: the button can be covered by the top toolbar at narrow widths.
  if (!(await tryClick(btn.first()))) return false;
  await page.waitForTimeout(700);
  return true;
}

/** Type into the tree's node search box. */
export async function fillSearch(page, text) {
  const input = page.getByPlaceholder(/search nodes/i);
  if ((await input.count()) === 0) return false;
  await input.first().fill(text);
  await page.waitForTimeout(700);
  return true;
}

/** Open one of the detail-dock tabs (Inspector / Resources / Cameras). */
export async function openDetailTab(page, name) {
  for (const candidate of [page.getByRole('tab', { name }), page.getByText(name, { exact: true })]) {
    if ((await candidate.count()) && (await tryClick(candidate.first()))) {
      await page.waitForTimeout(300);
      return true;
    }
  }
  return false;
}

/**
 * Uploads a local file for one missing-resource path through the Resources tab's per-row
 * `<input type="file">`, which drives the late-arrival pipeline (provideFile, then useResource
 * 'loaded', then a re-render).
 */
export async function uploadResource(page, resPath, diskPath) {
  const input = page.locator(`div[data-path="${resPath}"] input[type="file"]`);
  await input.waitFor({ state: 'attached', timeout: ACTION_TIMEOUT_MS });
  await input.setInputFiles(diskPath);
  await page.waitForTimeout(900); // re-resolve + re-render settle
}
