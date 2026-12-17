import { viewStillDrawing } from '../visual/previewServer.mjs';
import { PERFORMANCE_TESTIDS } from '../visual/preview/appContract.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';

// Labels and the previews unmount scene materials, which free their programs as Godot's do.
export const KEPT_PROGRAM_TOGGLES = {
  'unit-editor-helpers.tscn': ['Gizmos', 'Collisions', 'Navigation', 'Grid'],
  'unit-collision-shapes-2d.tscn': ['Collisions'],
};

/** Reads the panel this often until its count holds: it publishes a window of frames at a time. */
const COUNT_READ_INTERVAL_MS = 500;
const COUNT_READS_HELD = 3;
const COUNT_READS_MAX = 40;

async function toggleMenu(page) {
  await page.getByTestId('display-menu-button').click();
}

async function flip(page, label) {
  await toggleMenu(page);
  await page.getByTestId(`display-toggle-${label}`).click();
  await toggleMenu(page);
}

async function isOn(page, label) {
  await toggleMenu(page);
  const checked = await page.getByTestId(`display-toggle-${label}`).isChecked();
  await toggleMenu(page);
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
  return count;
}

/** The programs each flip off frees and each flip back on compiles, with the helper drawn first. */
async function runFixture(browser, baseUrl, fixture) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture,
    label: 'Kept programs',
  });
  try {
    await flip(page, 'Performance');
    const flips = {};
    for (const label of KEPT_PROGRAM_TOGGLES[fixture]) {
      if (!(await isOn(page, label))) await flip(page, label);
      const shown = await settledProgramCount(page);
      await flip(page, label);
      const hidden = await settledProgramCount(page);
      await flip(page, label);
      flips[label] = { freed: shown - hidden, compiled: (await settledProgramCount(page)) - hidden };
    }
    return { flips, diagnostics };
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
  for (const [fixture, { flips, diagnostics }] of Object.entries(runs)) {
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
export const measureKeptPrograms = (runs) =>
  `kept programs  ${Object.values(runs)
    .flatMap(({ flips }) => Object.entries(flips))
    .map(([label, { freed, compiled }]) => `${label} freed=${freed} compiled=${compiled}`)
    .join(' ')}`;
