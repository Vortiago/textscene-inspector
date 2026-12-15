import { findCanvas, gotoFixture, settleCanvas } from '../visual/previewServer.mjs';
import {
  formatMatrix,
  installViewMatrixProbe,
  VIEW_PROBE_PARAMS,
  matricesClose,
  matricesEqual,
  readViewProbe,
} from './cameraProbe.mjs';
import { navigate } from './cameraPreviewScenario.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { FIXTURE_2D, FIXTURE_3D } from './editorViewScenarios.mjs';
import { openFixture } from './openFixture.mjs';
import { dragStage, formatFrameView, frameViewOf, frameViewsClose } from './stage2D.mjs';

// Past STORE_DELAY_MS (300 ms), the quiet after the last move that stores the pose.
const STORE_WAIT_MS = 1000;
const DRAG_PX = 80;
// A restored transform rebuilds the eye from its rotation, so the last float32 bits may differ.
const MATRIX_TOLERANCE = 1e-5;
// A restored pan is rebuilt from the view centre and zoom, so its last bits may differ.
const PAN_TOLERANCE_PX = 1e-6;

async function openSettled(page, baseUrl, fixture) {
  await gotoFixture(page, baseUrl, fixture, undefined, VIEW_PROBE_PARAMS);
  const { canvas, reason } = await findCanvas(page);
  if (reason) throw new Error(`[reopen] ${fixture}: ${reason}`);
  await settleCanvas(page, canvas);
  return canvas;
}

const viewMatrixOf = async (page) => (await readViewProbe(page))?.matrix ?? null;

/** Each scene must reopen at the pose it was left at, as Godot's editor state does (editor_node.cpp:4816). */
export async function runReopenScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE_3D,
    label: 'reopen',
    initScripts: [[installViewMatrixProbe, undefined]],
    params: VIEW_PROBE_PARAMS,
  });
  await settleCanvas(page, canvas);
  const opened3D = await viewMatrixOf(page);
  await navigate(page, canvas);
  await page.waitForTimeout(STORE_WAIT_MS);
  const left3D = await viewMatrixOf(page);

  await openSettled(page, baseUrl, FIXTURE_2D);
  const opened2D = await frameViewOf(page);
  await dragStage(page, { dx: DRAG_PX, dy: DRAG_PX / 2 });
  await page.waitForTimeout(STORE_WAIT_MS);
  const left2D = await frameViewOf(page);

  await openSettled(page, baseUrl, FIXTURE_3D);
  const reopened3D = await viewMatrixOf(page);
  await openSettled(page, baseUrl, FIXTURE_2D);
  const reopened2D = await frameViewOf(page);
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
  gate.check(
    !frameViewsClose(opened2D, left2D, PAN_TOLERANCE_PX),
    '[reopen] the 2D drag did not move the view'
  );
  gate.check(
    frameViewsClose(left2D, reopened2D, PAN_TOLERANCE_PX),
    `[reopen] the 2D scene reopened at ${formatFrameView(reopened2D)}, expected ${formatFrameView(left2D)}`
  );
}
