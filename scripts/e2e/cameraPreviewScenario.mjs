import { settleCanvas } from '../visual/previewServer.mjs';
import { installViewMatrixProbe, matricesEqual, formatMatrix, readViewProbe } from './cameraProbe.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';
import { awaitInputShown, expandAllTreeRows, readSelectedPaths, selectOutlinerNode } from './outliner.mjs';
import { appearsWithin } from './waits.mjs';

export const CAMERA_PREVIEW_FIXTURE = 'unit-multi-camera.tscn';
const PREVIEWED_CAMERA = 'TopCamera';
const EDITOR_CAMERA_ROW = 'Editor camera';
// Off the middle of both views, so no click below picks it.
const SELECTED_NODE = 'Root/LabelSideCam';
const BOX = 'Root/Box';
// From the middle of the view: on the box in both views, and under the title that TopCamera sees over it.
const BOX_OFFSET_Y = 24;

// Navigation that moves nothing draws no frame, so it waits a fixed time, as `editorViewScenarios.mjs` does.
const NAVIGATION_SETTLE_MS = 400;
// Each camera switch draws a new view in a frame or two. A switch that never draws one
// times out here, and the check below reports the unchanged matrix.
const SWITCH_TIMEOUT_MS = 5000;

async function readViewMatrix(page) {
  return (await readViewProbe(page))?.matrix ?? null;
}

// A read of the probe in the page and in its render worker.
const SWITCH_POLL_MS = 50;

/** Runs `step`, then waits until the GPU receives a view matrix other than the one before it. */
async function switchView(page, step) {
  const before = JSON.stringify(await readViewMatrix(page));
  await step();
  const deadline = Date.now() + SWITCH_TIMEOUT_MS;
  while (Date.now() < deadline && JSON.stringify(await readViewMatrix(page)) === before)
    await page.waitForTimeout(SWITCH_POLL_MS);
  return readViewMatrix(page);
}

export function clickCameraRow(page, name) {
  return page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

/** An orbit, a pan and a wheel zoom over the middle of the canvas. */
export async function navigate(page, canvas) {
  const box = await canvas.boundingBox();
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(centre.x + 150, centre.y + 40, { steps: 8 });
  await page.mouse.up({ button: 'middle' });
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Shift');
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(NAVIGATION_SETTLE_MS);
}

/** The selected rows after a click on the box. */
async function clickBox(page, canvas) {
  const { width, height } = await canvas.boundingBox();
  await canvas.click({ position: { x: width / 2, y: height / 2 + BOX_OFFSET_Y } });
  await awaitInputShown(page);
  return readSelectedPaths(page);
}

export async function runCameraPreviewScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: CAMERA_PREVIEW_FIXTURE,
    label: 'camera preview',
    initScripts: [[installViewMatrixProbe, undefined]],
    workerScripts: [[installViewMatrixProbe, undefined]],
  });
  await settleCanvas(page, canvas);
  const editor = await readViewMatrix(page);
  await expandAllTreeRows(page);
  await selectOutlinerNode(page, SELECTED_NODE);

  await page.getByRole('tab', { name: 'Cameras' }).click();
  const preview = await switchView(page, () => clickCameraRow(page, PREVIEWED_CAMERA));
  await navigate(page, canvas);
  const previewAfterNavigation = await readViewMatrix(page);
  const selectedInPreview = await clickBox(page, canvas);

  const editorAfterPreview = await switchView(page, () => clickCameraRow(page, EDITOR_CAMERA_ROW));
  const selectedAfterPreview = await clickBox(page, canvas);
  const previewAgain = await switchView(page, () => clickCameraRow(page, PREVIEWED_CAMERA));
  const editorAfterReset = await switchView(page, () => page.getByTestId('reset-camera-button').click());
  await navigate(page, canvas);
  const editorAfterOrbitReset = await switchView(page, () => page.getByTestId('reset-camera-button').click());
  const freelook = await pressFreelook(page);

  await context.close();

  return {
    editor,
    preview,
    previewAfterNavigation,
    selectedInPreview,
    editorAfterPreview,
    selectedAfterPreview,
    previewAgain,
    editorAfterReset,
    editorAfterOrbitReset,
    freelook,
    diagnostics,
  };
}

/** The Freelook button's pressed state after a click, and after Escape ends the pointer lock. */
async function pressFreelook(page) {
  const button = page.getByTestId('freelook-button');
  await button.click();
  const isPressedAfterClick = await waitForPressed(button, 'true');
  await page.keyboard.press('Escape');
  const isPressedAfterEscape = await waitForPressed(button, 'false').then((reached) => !reached);
  return { isPressedAfterClick, isPressedAfterEscape };
}

function waitForPressed(button, pressed) {
  return appearsWithin(button.and(button.page().locator(`[aria-pressed="${pressed}"]`)), SWITCH_TIMEOUT_MS);
}

/** Records the scenario's claims on `gate`. */
export function checkCameraPreview(gate, result) {
  const label = '[camera preview]';
  gate.check(
    !!result.editor && !!result.preview,
    `${label} the viewMatrix probe never captured an upload, so no comparison below proves anything`
  );
  gate.check(
    !matricesEqual(result.editor, result.preview),
    `${label} previewing ${PREVIEWED_CAMERA} left the view on the editor camera\n` +
      `    editor:  ${formatMatrix(result.editor)}`
  );
  const sameView = (expected, found, claim) =>
    gate.check(
      matricesEqual(expected, found),
      `${label} ${claim}\n    expected: ${formatMatrix(expected)}\n    found:    ${formatMatrix(found)}`
    );
  sameView(result.preview, result.previewAfterNavigation, 'navigation moved the previewed Camera3D');
  sameView(result.editor, result.editorAfterPreview, 'ending the preview did not restore the editor camera');
  sameView(result.preview, result.previewAgain, 'a second preview showed another pose than the first');
  sameView(result.editor, result.editorAfterReset, 'Reset Camera left the preview on screen');
  sameView(result.editor, result.editorAfterOrbitReset, 'Reset Camera left the orbit on screen');
  const selects = (expected, found, click) =>
    gate.check(
      found?.length === 1 && found[0] === expected,
      `${label} ${click} selects [${found?.join(', ')}], expected [${expected}]`
    );
  selects(SELECTED_NODE, result.selectedInPreview, 'a click in the preview');
  selects(BOX, result.selectedAfterPreview, 'a click on the box after the preview');
  gate.check(result.freelook?.isPressedAfterClick === true, `${label} a click on Freelook did not press it`);
  gate.check(result.freelook?.isPressedAfterEscape === false, `${label} Escape left Freelook pressed`);
  checkDiagnostics(gate, label, result.diagnostics);
}
