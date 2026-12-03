import { settleCanvas } from '../visual/previewServer.mjs';
import { openFixture } from './openFixture.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { FIXTURE_2D } from './editorViewScenarios.mjs';
import { appearsWithin } from './waits.mjs';

/* global window */
// `window` exists only in the browser that runs the `page.evaluate` callback.

/** Enough zoom clicks that a view that opens again at its fit shows another readout. */
const ZOOM_CLICKS = 3;
/** The lenient parser finds no node in this text, so the shell shows its parse error. */
const UNPARSABLE_TEXT = '[this is { not valid tscn at all';

/** Zooms the 2D view, breaks the scene's text, fixes it, and reads the zoom before and after. */
export async function runParseErrorScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FIXTURE_2D,
    label: 'parse error',
  });
  await settleCanvas(page, canvas);
  const readout = page.getByTestId('canvas-2d-zoom').locator('span');
  const opened = await readout.textContent();
  const zoomIn = page.getByTestId('canvas-2d-zoom').getByRole('button', { name: 'Zoom in' });
  for (let click = 0; click < ZOOM_CLICKS; click++) await zoomIn.click();
  const zoomed = await readout.textContent();
  // The VS Code host forwards every text, a broken one too, as `setSource` does here.
  const setSource = (text) => page.evaluate((next) => window.textscene.scene.setSource(next), text);
  const text = await page.getByTestId('source-pane').locator('textarea').inputValue();
  await setSource(UNPARSABLE_TEXT);
  const banner = page.getByRole('alert').filter({ hasText: 'Parse error' });
  const sawParseError = await appearsWithin(banner);
  await setSource(text);
  await banner.waitFor({ state: 'detached' });
  await settleCanvas(page, canvas);
  const fixed = await readout.textContent();
  await context.close();
  return { opened, zoomed, sawParseError, fixed, diagnostics };
}

/** Records the scenario's claims on `gate`. */
export function checkParseError(gate, { opened, zoomed, sawParseError, fixed, diagnostics }) {
  checkDiagnostics(gate, '[parse error]', diagnostics);
  gate.check(zoomed !== opened, `[parse error] ${ZOOM_CLICKS} zoom clicks left the readout at ${opened}`);
  gate.check(sawParseError, '[parse error] the broken text showed no parse error banner');
  gate.check(
    fixed === zoomed,
    `[parse error] the fixed text shows the zoom at ${fixed}, expected the ${zoomed} it had before the error`
  );
}

export function measureParseError({ opened, zoomed, fixed }) {
  return `parse error  opened=${opened} zoomed=${zoomed} after the fix=${fixed}`;
}
