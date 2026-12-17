/**
 * Outliner interaction for the web-app E2E gate. A row's node path ends in its
 * name (`joinPath(parentPath, node.name)` in `TreeNode.tsx`), so
 * `data-node-path` alone proves the tree's shape and every row's name.
 */
import { awaitWorkerAnswer } from '../visual/preview/workerFrames.mjs';

/** Expands every collapsed row so nested rows are reachable. */
export async function expandAllTreeRows(page, { maxRounds = 60 } = {}) {
  for (let round = 0; round < maxRounds; round++) {
    const collapsed = page.locator('[aria-label="Expand"]');
    if ((await collapsed.count()) === 0) return round;
    // Dispatched, not a pointer click, which waits on frames that a software renderer slows.
    await collapsed.first().dispatchEvent('click');
    await page.waitForTimeout(80);
  }
  throw new Error(`outliner still has collapsed rows after ${maxRounds} expand rounds`);
}

/** Every row in the DOM, in document order, without collapsed rows' children. */
export async function readOutlinerPaths(page) {
  return page.$$eval('[data-node-path]', (nodes) => nodes.map((node) => node.getAttribute('data-node-path')));
}

/** The node paths of the selected rows, in document order. */
export async function readSelectedPaths(page) {
  return page.$$eval('[role="treeitem"][aria-selected="true"]', (rows) =>
    rows.map((row) => row.parentElement?.getAttribute('data-node-path'))
  );
}

/** How long React takes to show a selection or a view change once its state holds it. */
export const SELECT_SETTLE_MS = 400;

/** Waits until the view and the panels show an input: the render worker's answer, then React's render. */
export async function awaitInputShown(page) {
  await awaitWorkerAnswer(page);
  await page.waitForTimeout(SELECT_SETTLE_MS);
}

/** The row of the node at `nodePath`, by its exact path. */
export function treeRow(page, nodePath) {
  return page.locator(`[data-node-path="${nodePath}"] > [role="treeitem"]`).first();
}

/** Clicks a row by its exact node path, as a user selects in the tree. */
export async function selectOutlinerNode(page, nodePath) {
  const row = treeRow(page, nodePath);
  await row.waitFor({ state: 'visible', timeout: 10000 });
  await row.click();
}

/**
 * Exact-order equality of two node-path lists: the order is the tree's authored
 * child order, so a swap is a regression.
 */
function arraysEqual(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Missing and extra node paths for a failure message, ignoring order. */
function describeNodePathMismatch(expected, actual) {
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  return {
    missing: expected.filter((path) => !actualSet.has(path)),
    extra: actual.filter((path) => !expectedSet.has(path)),
  };
}

/** Fails `gate` unless `actual` lists `expected` in order, naming the missing and extra paths. */
export function checkNodePaths(gate, label, expected, actual) {
  if (arraysEqual(expected, actual)) return;
  const { missing, extra } = describeNodePathMismatch(expected, actual ?? []);
  gate.check(
    false,
    `${label} lists [${(actual ?? []).join(', ')}], expected [${expected.join(', ')}] ` +
      `(missing: [${missing.join(', ')}], extra: [${extra.join(', ')}])`
  );
}
