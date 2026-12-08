import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';
import { expandAllTreeRows, selectOutlinerNode } from './outliner.mjs';
import { appearsWithin } from './waits.mjs';

export const PANELS_FIXTURE = 'unit-animation-player.tscn';
const PLAYER_PATH = 'Scene/AnimationPlayer';
/** The time the Animation tab shows before playback, which starts stopped (ADR-0012). */
export const STOPPED_TIME = '0:00.00 /';
// A tab or a panel shows on the next render, and playback ticks from the next frame.
const SHOW_TIMEOUT_MS = 5_000;

/** The timecode once it no longer reads `from`, else what it reads at the timeout. */
async function timecodeAfter(page, from) {
  const timecode = page.getByTestId('timecode');
  await page
    .waitForFunction(
      ([element, before]) => element?.textContent !== before,
      [await timecode.elementHandle(), from],
      { timeout: SHOW_TIMEOUT_MS }
    )
    .catch(() => {});
  return timecode.textContent();
}

/** Plays the selected AnimationPlayer from the Animation tab: the timecodes before and after Play. */
async function playFromAnimationTab(page) {
  await expandAllTreeRows(page);
  await selectOutlinerNode(page, PLAYER_PATH);
  const tab = page.getByRole('tab', { name: 'Animation', exact: true });
  const hasTab = await appearsWithin(tab, SHOW_TIMEOUT_MS);
  if (!hasTab) return { hasTab, stopped: null, playing: null };
  await tab.click();
  const stopped = await page.getByTestId('timecode').textContent();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  return { hasTab, stopped, playing: await timecodeAfter(page, stopped) };
}

/** Opens the viewport controls help from its hint: the panel's label, or null for no panel. */
async function openControlsHelp(page) {
  await page.getByTestId('viewport-controls-hint').click();
  const panel = page.getByTestId('viewport-controls-panel');
  const isShown = await appearsWithin(panel, SHOW_TIMEOUT_MS);
  return isShown ? panel.getAttribute('aria-label') : null;
}

/** The panels of the previewer package that no other scenario opens, on one fixture. */
export async function runPanelsScenario(browser, baseUrl) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: PANELS_FIXTURE,
    label: 'panels',
  });
  // A click before the first draws finish waits on the compile and can outlast its timeout.
  await shootCanvas(page, 'panels');
  const animation = await playFromAnimationTab(page);
  const helpLabel = await openControlsHelp(page);
  await context.close();
  return { animation, helpLabel, diagnostics };
}

/** Records the scenario's claims on `gate`. */
export function checkPanels(gate, { animation, helpLabel, diagnostics }) {
  gate.check(animation.hasTab, `[panels] selecting ${PLAYER_PATH} shows no Animation tab`);
  if (animation.hasTab) {
    gate.check(
      animation.stopped?.startsWith(STOPPED_TIME),
      `[panels] the Animation tab opens at ${animation.stopped}, expected ${STOPPED_TIME}`
    );
    gate.check(
      animation.playing !== animation.stopped,
      `[panels] Play leaves the timecode at ${animation.playing}, expected it to advance`
    );
  }
  gate.check(
    helpLabel === '3D viewport controls',
    `[panels] the controls help opens with ${JSON.stringify(helpLabel)}, expected "3D viewport controls"`
  );
  checkDiagnostics(gate, `[panels] ${PANELS_FIXTURE}`, diagnostics);
}
