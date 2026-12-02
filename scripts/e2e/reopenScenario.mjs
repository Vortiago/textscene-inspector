/**
 * The reopen scenario of the web-app E2E gate. It moves the 3D and the 2D editor camera, opens
 * another scene, and opens each scene again in a new page load: each must open at the pose it
 * was left at, as Godot's editor state does (`editor_node.cpp:4816`).
 */
import {
  CANVAS_2D_TESTIDS,
  EDITOR_POSE_STORAGE_PREFIX,
  findCanvas,
  gotoFixture,
  settleCanvas,
} from '../visual/previewServer.mjs';
import { formatMatrix, installViewMatrixProbe, matricesEqual, readViewProbe } from './cameraProbe.mjs';
import { navigate } from './cameraPreviewScenario.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { FIXTURE_2D, FIXTURE_3D } from './editorViewScenarios.mjs';
import { openFixture } from './openFixture.mjs';

/* global window */
// `window` exists only in the browser that runs the `page.waitForFunction` callback.

// Longer than the previewer's quiet before it stores a pose (`STORE_DELAY_MS`, 300 ms).
const STORE_TIMEOUT_MS = 5000;
const DRAG_PX = 80;
// A restored transform rebuilds the eye from its rotation, so the float32 view matrix may differ in the last bits.
const MATRIX_TOLERANCE = 1e-5;

function matricesClose(a, b) {
  return (
    Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, i) => Math.abs(value - b[i]) < MATRIX_TOLERANCE)
  );
}

/** Waits until the previewer has stored a pose for `fixture`, keyed by a path that ends in it. */
function poseStored(page, fixture) {
  return page.waitForFunction(
    ([prefix, name]) =>
      Object.keys(window.localStorage).some((key) => key.startsWith(prefix) && key.endsWith(name)),
    [EDITOR_POSE_STORAGE_PREFIX, fixture],
    { timeout: STORE_TIMEOUT_MS }
  );
}

async function openSettled(page, baseUrl, fixture) {
  await gotoFixture(page, baseUrl, fixture);
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[reopen] ${fixture}: ${reason}`);
  await settleCanvas(page, canvas);
  return canvas;
}

const frameTransformOf = (page) =>
  page.getByTestId(CANVAS_2D_TESTIDS.frame).evaluate((frame) => frame.style.transform);

async function dragStage(page) {
  const stage = await page.getByTestId(CANVAS_2D_TESTIDS.stage).boundingBox();
  const x = stage.x + stage.width / 2;
  const y = stage.y + stage.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + DRAG_PX, y + DRAG_PX / 2, { steps: 8 });
  await page.mouse.up();
}

const viewMatrixOf = async (page) => (await readViewProbe(page))?.matrix ?? null;

export async function runReopenScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE_3D,
    label: 'reopen',
    initScripts: [[installViewMatrixProbe, undefined]],
  });
  await settleCanvas(page, canvas);
  const opened3D = await viewMatrixOf(page);
  await navigate(page, canvas);
  await poseStored(page, FIXTURE_3D);
  const left3D = await viewMatrixOf(page);

  await openSettled(page, baseUrl, FIXTURE_2D);
  const opened2D = await frameTransformOf(page);
  await dragStage(page);
  await poseStored(page, FIXTURE_2D);
  const left2D = await frameTransformOf(page);

  await openSettled(page, baseUrl, FIXTURE_3D);
  const reopened3D = await viewMatrixOf(page);
  await openSettled(page, baseUrl, FIXTURE_2D);
  const reopened2D = await frameTransformOf(page);
  await context.close();

  return { opened3D, left3D, reopened3D, opened2D, left2D, reopened2D, diagnostics };
}

/** Records the scenario's claims on `gate`. */
export function checkReopen(
  gate,
  { opened3D, left3D, reopened3D, opened2D, left2D, reopened2D, diagnostics }
) {
  checkDiagnostics(gate, '[reopen]', diagnostics);
  gate.check(!matricesEqual(opened3D, left3D), '[reopen] the 3D navigation did not move the editor camera');
  gate.check(
    matricesClose(left3D, reopened3D),
    `[reopen] the 3D scene reopened at ${formatMatrix(reopened3D)}, expected ${formatMatrix(left3D)}`
  );
  gate.check(opened2D !== left2D, '[reopen] the 2D drag did not move the view');
  gate.check(left2D === reopened2D, `[reopen] the 2D scene reopened at ${reopened2D}, expected ${left2D}`);
}
