import { PNG } from 'pngjs';
import { CANVAS_2D_TESTIDS, settleCanvas } from '../visual/previewServer.mjs';
import { openFixture } from './openFixture.mjs';
import { awaitInputShown, expandAllTreeRows, readSelectedPaths, selectOutlinerNode } from './outliner.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { FIXTURE_2D } from './editorViewScenarios.mjs';
import { frameViewOf } from './stage2D.mjs';

/** The 96x96 marker sprite at World (576, 324) plus (140, 0), so its rect spans these canvas pixels. */
export const CLICKED = 'World/Right';
const CLICKED_RECT = { x: 668, y: 276, w: 96, h: 96 };
const NOTHING_AT = { x: 100, y: 100 };
/** Group at (0, -140) turned 0.5 rad, child at (70, 0): its centre is 576 + 70 cos 0.5, 184 + 70 sin 0.5. */
export const TREE_PICK = 'World/Group/ChildSprite';
export const TREE_PICK_CENTRE = { x: 576 + 70 * Math.cos(0.5), y: 184 + 70 * Math.sin(0.5) };

/** The page draws on the main thread with `renderThread=page`, and in a worker by default. */
const PATHS = [
  { label: 'page', params: { renderThread: 'page' } },
  { label: 'worker', params: {} },
];

/** Stage pixels the frame's colour (canvas_item_editor_plugin.cpp:3800) lands on over the dark stage. */
const isSelectionOrange = (r, g, b) => r > 170 && g > 90 && g < 190 && b < 150 && r - b > 70;

export async function runSelect2DScenario(browser, baseUrl) {
  const results = [];
  for (const { label, params } of PATHS)
    results.push({ label, ...(await runOnPath(browser, baseUrl, label, params)) });
  return results;
}

async function runOnPath(browser, baseUrl, label, params) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE_2D,
    label: `select 2D ${label}`,
    params,
  });
  await settleCanvas(page, canvas);
  await expandAllTreeRows(page);
  const toClient = await canvasToClient(page);
  const centre = { x: CLICKED_RECT.x + CLICKED_RECT.w / 2, y: CLICKED_RECT.y + CLICKED_RECT.h / 2 };
  const edgeStrip = stripAlongTop(toClient, CLICKED_RECT);

  const orangeBefore = await countOrange(page, edgeStrip);
  await clickAt(page, toClient(centre));
  const afterClick = await readSelection(page);
  const orangeAfter = await countOrange(page, edgeStrip);

  await page.keyboard.down('Shift');
  await clickAt(page, toClient(centre));
  await page.keyboard.up('Shift');
  const afterShiftClick = await readSelectedPaths(page);

  await clickAt(page, toClient(centre));
  await clickAt(page, toClient(NOTHING_AT));
  const afterNothing = await readSelection(page);

  await selectOutlinerNode(page, TREE_PICK);
  await awaitInputShown(page);
  const afterTree = await readSelection(page);

  await context.close();
  return {
    expected: {
      rect: CLICKED_RECT,
      treeCentre: toClient(TREE_PICK_CENTRE),
      clickedCorners: cornersOn(toClient),
    },
    afterClick,
    orangeBefore,
    orangeAfter,
    afterShiftClick,
    afterNothing,
    afterTree,
    diagnostics,
  };
}

/** Maps canvas pixels to page pixels through the stage's shown pan and zoom. */
async function canvasToClient(page) {
  const stage = await page.getByTestId(CANVAS_2D_TESTIDS.stage).boundingBox();
  const view = await frameViewOf(page);
  if (!stage || !view) throw new Error('expected a 2D stage with a frame view, got none');
  return ({ x, y }) => ({ x: stage.x + view.x + x * view.zoom, y: stage.y + view.y + y * view.zoom });
}

function cornersOn(toClient) {
  const { x, y, w, h } = CLICKED_RECT;
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ].map(toClient);
}

/** A strip of page pixels across the rect's top edge, where the frame's line lies. */
function stripAlongTop(toClient, { x, y, w }) {
  const left = toClient({ x, y });
  const right = toClient({ x: x + w, y });
  return { x: left.x + 4, y: left.y - 4, width: right.x - left.x - 8, height: 8 };
}

async function clickAt(page, { x, y }) {
  await page.mouse.click(x, y);
  await awaitInputShown(page);
}

async function countOrange(page, clip) {
  const { data } = PNG.sync.read(await page.screenshot({ clip }));
  let count = 0;
  for (let i = 0; i < data.length; i += 4)
    if (isSelectionOrange(data[i], data[i + 1], data[i + 2])) count += 1;
  return count;
}

/** The selected rows, and the frame the stage draws, as page points. */
async function readSelection(page) {
  const rows = await readSelectedPaths(page);
  const frame = await page
    .getByTestId(CANVAS_2D_TESTIDS.selection)
    .locator('[data-kind="box"]')
    .evaluateAll((boxes) => boxes.map((box) => box.getAttribute('points')));
  const stage = await page.getByTestId(CANVAS_2D_TESTIDS.stage).boundingBox();
  const corners = frame[0]
    ?.split(' ')
    .map((pair) => pair.split(',').map(Number))
    .map(([x, y]) => ({ x: stage.x + x, y: stage.y + y }));
  return { rows, frames: frame.length, corners: corners ?? null };
}

const TOLERANCE_PX = 1;
const near = (a, b) => Math.abs(a.x - b.x) <= TOLERANCE_PX && Math.abs(a.y - b.y) <= TOLERANCE_PX;
const centreOf = (corners) => ({
  x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
  y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
});
const listed = (rows) => `[${rows.join(', ')}]`;
/** The fit view draws the 2 px line about 40 px long in the strip; no frame leaves none. */
const ORANGE_FLOOR = 20;

/** Records the scenario's claims on `gate`, per render path. */
export function checkSelect2D(gate, results) {
  for (const result of results) checkPath(gate, result);
}

function checkPath(
  gate,
  {
    label,
    expected,
    afterClick,
    orangeBefore,
    orangeAfter,
    afterShiftClick,
    afterNothing,
    afterTree,
    diagnostics,
  }
) {
  const tag = `[select 2D ${label}]`;
  checkDiagnostics(gate, tag, diagnostics);
  gate.check(
    afterClick.rows.length === 1 && afterClick.rows[0] === CLICKED,
    `${tag} a click on ${CLICKED} selects ${listed(afterClick.rows)}, expected [${CLICKED}]`
  );
  gate.check(
    afterClick.corners?.length === 4 &&
      afterClick.corners.every((corner, i) => near(corner, expected.clickedCorners[i])),
    `${tag} the frame of ${CLICKED} sits at ${JSON.stringify(afterClick.corners)}, expected ${JSON.stringify(expected.clickedCorners)}`
  );
  gate.check(
    orangeAfter >= ORANGE_FLOOR && orangeBefore < ORANGE_FLOOR / 4,
    `${tag} the frame's colour covers ${orangeAfter} px of its edge (${orangeBefore} before), expected at least ${ORANGE_FLOOR}`
  );
  gate.check(
    afterShiftClick.length === 0,
    `${tag} a Shift click on the selected ${CLICKED} leaves ${listed(afterShiftClick)}, expected none`
  );
  gate.check(
    afterNothing.rows.length === 0 && afterNothing.frames === 0,
    `${tag} a click on nothing leaves ${listed(afterNothing.rows)} and ${afterNothing.frames} frames, expected none`
  );
  gate.check(
    afterTree.rows[0] === TREE_PICK &&
      afterTree.corners !== null &&
      near(centreOf(afterTree.corners), expected.treeCentre),
    `${tag} the tree row ${TREE_PICK} draws a frame centred at ${JSON.stringify(afterTree.corners && centreOf(afterTree.corners))}, expected ${JSON.stringify(expected.treeCentre)}`
  );
}

export function measureSelect2D(results) {
  return results
    .map(
      ({ label, orangeBefore, orangeAfter }) =>
        `select 2D ${label}  frame px=${orangeAfter} (before ${orangeBefore})`
    )
    .join(' | ');
}
