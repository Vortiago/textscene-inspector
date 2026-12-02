/**
 * The reopen scenario of the web-app E2E gate. It moves the 3D and the 2D editor camera, opens
 * another scene, and opens each scene again in a new page load: each must open at the pose it
 * was left at, as Godot's editor state does (`editor_node.cpp:4816`).
 */
import { CANVAS_2D_TESTIDS, findCanvas, gotoFixture, settleCanvas } from '../visual/previewServer.mjs';
import {
  formatMatrix,
  installViewMatrixProbe,
  matricesClose,
  matricesEqual,
  readViewProbe,
} from './cameraProbe.mjs';
import { navigate } from './cameraPreviewScenario.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { FIXTURE_2D, FIXTURE_3D } from './editorViewScenarios.mjs';
import { openFixture } from './openFixture.mjs';

// Longer than the previewer's quiet after the last input before it stores a pose (`STORE_DELAY_MS`,
// 300 ms). A fixed wait, as a press already stores the pose before the move.
const STORE_WAIT_MS = 1000;
const DRAG_PX = 80;
// A restored transform rebuilds the eye from its rotation, so the float32 view matrix may differ in the last bits.
const MATRIX_TOLERANCE = 1e-5;
// A restored 2D pan is rebuilt from the view centre and zoom, so it may differ from the left one in the last bits.
const PAN_TOLERANCE_PX = 1e-6;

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
  if (!stage) throw new Error('[reopen] expected a visible 2D stage to drag, got none');
  const x = stage.x + stage.width / 2;
  const y = stage.y + stage.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + DRAG_PX, y + DRAG_PX / 2, { steps: 8 });
  await page.mouse.up();
}

/** The numbers of a frame's `translate(…px, …px) scale(…)` transform, in order. */
function transformNumbers(transform) {
  return (transform ?? '').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)?.map(Number) ?? [];
}

function transformsClose(a, b) {
  const [numbersA, numbersB] = [transformNumbers(a), transformNumbers(b)];
  return (
    numbersA.length > 0 &&
    numbersA.length === numbersB.length &&
    numbersA.every((value, index) => Math.abs(value - numbersB[index]) < PAN_TOLERANCE_PX)
  );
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
  await page.waitForTimeout(STORE_WAIT_MS);
  const left3D = await viewMatrixOf(page);

  await openSettled(page, baseUrl, FIXTURE_2D);
  const opened2D = await frameTransformOf(page);
  await dragStage(page);
  await page.waitForTimeout(STORE_WAIT_MS);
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
    matricesClose(left3D, reopened3D, MATRIX_TOLERANCE),
    `[reopen] the 3D scene reopened at ${formatMatrix(reopened3D)}, expected ${formatMatrix(left3D)}`
  );
  gate.check(opened2D !== left2D, '[reopen] the 2D drag did not move the view');
  gate.check(
    transformsClose(left2D, reopened2D),
    `[reopen] the 2D scene reopened at ${reopened2D}, expected ${left2D}`
  );
}
