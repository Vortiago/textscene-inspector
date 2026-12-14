import { settleCanvas } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';
import { loadingScreenShown, readLoadingScreenSeen, recordLoadingScreen } from './loadingScreenProbe.mjs';

export const LOADING_SCREEN_FIXTURE = 'boot-splash/unit-boot-splash.tscn';
/** `boot_splash/bg_color` of the fixture's project.godot, as CSS gives it back. */
const SPLASH_COLOR = 'rgb(0, 128, 255)';

export async function runLoadingScreenScenario(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: LOADING_SCREEN_FIXTURE,
    label: 'loading screen',
    initScripts: [recordLoadingScreen],
  });
  await settleCanvas(page, canvas);
  const seen = await readLoadingScreenSeen(page);
  const isAttached = await loadingScreenShown(page);
  await context.close();
  return { seen, isAttached, diagnostics };
}

/** Records the scenario's claims on `gate`. */
export function checkLoadingScreen(gate, { seen, isAttached, diagnostics }) {
  gate.check(
    seen.color === SPLASH_COLOR,
    `[loading screen] colour while loading: expected ${SPLASH_COLOR}, got ${seen.color ?? 'never shown'}`
  );
  gate.check(
    seen.image !== null,
    `[loading screen] splash image: expected res://splash.png drawn while loading, got none`
  );
  if (seen.wasShown) {
    const indicator = seen.indicator;
    gate.check(
      indicator?.centered &&
        indicator.belowCenter &&
        indicator.file === LOADING_SCREEN_FIXTURE.split('/').at(-1),
      `[loading screen] expected the scene name centered below the splash, got ${JSON.stringify(indicator)}`
    );
  }
  gate.check(!isAttached, '[loading screen] after the first whole frame: expected gone, got still shown');
  checkDiagnostics(gate, '[loading screen]', diagnostics);
}
