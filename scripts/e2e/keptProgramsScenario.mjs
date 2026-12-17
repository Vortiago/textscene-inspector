import { viewStillDrawing } from '../visual/previewServer.mjs';
import { PERFORMANCE_TESTIDS, UPDATE_BADGE_TESTID } from '../visual/preview/appContract.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';
import { flipDisplayToggle, toggleDisplayMenu } from './displayMenu.mjs';

// Labels unmount scene materials, which free their programs as Godot's do.
export const KEPT_PROGRAM_TOGGLES = {
  'unit-editor-helpers.tscn': ['Gizmos', 'Collisions', 'Navigation', 'Grid', 'Preview Sun', 'Preview Sky'],
  'unit-collision-shapes-2d.tscn': ['Collisions'],
};

/** Reads the panel this often until its count holds: it publishes a window of frames at a time. */
const COUNT_READ_INTERVAL_MS = 500;
const COUNT_READS_HELD = 3;
const COUNT_READS_MAX = 40;

async function isOn(page, label) {
  await toggleDisplayMenu(page);
  const checked = await page.getByTestId(`display-toggle-${label}`).isChecked();
  await toggleDisplayMenu(page);
  return checked;
}

async function readProgramCount(page) {
  return Number.parseInt(await page.getByTestId(PERFORMANCE_TESTIDS.programs).innerText(), 10);
}

/** The panel's program count once the view drew the last flip and the count held for a few windows. */
async function settledProgramCount(page) {
  const reason = await viewStillDrawing(page);
  if (reason) throw new Error(`[Kept programs] the view never drew the last flip: ${reason}`);
  let count = await readProgramCount(page);
  let held = 0;
  for (let read = 0; read < COUNT_READS_MAX && held < COUNT_READS_HELD; read++) {
    await page.waitForTimeout(COUNT_READ_INTERVAL_MS);
    const next = await readProgramCount(page);
    held = next === count ? held + 1 : 0;
    count = next;
  }
  if (held < COUNT_READS_HELD) throw new Error(`[Kept programs] the program count never held: last ${count}`);
  return count;
}

/* global document, MutationObserver, window */
// These exist only in the browser that runs the `page.evaluate` callbacks.

/** Records whether the update badge shows at any moment from now: a fast draw shows it for one commit. */
function watchUpdateBadge(testId) {
  window.__sawUpdateBadge = false;
  const selector = `[data-testid="${testId}"]`;
  const observer = new MutationObserver(() => {
    if (!document.querySelector(selector)) return;
    window.__sawUpdateBadge = true;
    observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/** Flips `label` and reports whether the update badge showed before the view drew it. */
async function flipShowingBadge(page, label, badges) {
  await page.evaluate(watchUpdateBadge, UPDATE_BADGE_TESTID);
  await flipDisplayToggle(page, label);
  const count = await settledProgramCount(page);
  badges.push({ label, wasShown: await page.evaluate(() => window.__sawUpdateBadge) });
  return count;
}

/** What a flip off frees and a flip back on compiles, once both states drew: only the first compiles. */
async function runFixture(browser, baseUrl, fixture) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture,
    label: 'Kept programs',
  });
  try {
    await flipDisplayToggle(page, 'Performance');
    const flips = {};
    const badges = [];
    for (const label of KEPT_PROGRAM_TOGGLES[fixture]) {
      if (!(await isOn(page, label))) await flipShowingBadge(page, label, badges);
      await flipShowingBadge(page, label, badges);
      const shown = await flipShowingBadge(page, label, badges);
      const hidden = await flipShowingBadge(page, label, badges);
      const compiled = (await flipShowingBadge(page, label, badges)) - hidden;
      flips[label] = { freed: shown - hidden, compiled };
    }
    return { flips, badges, diagnostics };
  } finally {
    await context.close();
  }
}

export async function runKeptProgramsScenario(browser, baseUrl) {
  const runs = {};
  for (const fixture of Object.keys(KEPT_PROGRAM_TOGGLES))
    runs[fixture] = await runFixture(browser, baseUrl, fixture);
  return runs;
}

/** Records the scenario's claims on `gate`. */
export function checkKeptPrograms(gate, runs) {
  for (const [fixture, { flips, badges, diagnostics }] of Object.entries(runs)) {
    for (const { label, wasShown } of badges)
      gate.check(wasShown, `[Kept programs] ${label} on ${fixture} drew with no "Updating preview" badge`);
    for (const [label, { freed, compiled }] of Object.entries(flips)) {
      gate.check(
        freed === 0,
        `[Kept programs] ${label} off on ${fixture} freed ${freed} programs, expected 0`
      );
      gate.check(
        compiled === 0,
        `[Kept programs] ${label} on again on ${fixture} compiled ${compiled} programs, expected 0`
      );
    }
    checkDiagnostics(gate, `[Kept programs ${fixture}]`, diagnostics);
  }
}

/** One line of what the scenario measured, pass or fail. */
export function measureKeptPrograms(runs) {
  const flips = Object.entries(runs).flatMap(([fixture, { flips }]) =>
    Object.entries(flips).map(
      ([label, { freed, compiled }]) => `${fixture} ${label} freed=${freed} compiled=${compiled}`
    )
  );
  const badges = Object.values(runs).flatMap(({ badges }) => badges);
  const shown = badges.filter(({ wasShown }) => wasShown).length;
  return `kept programs  ${flips.join(' ')}  badge shown on ${shown}/${badges.length} flips`;
}
