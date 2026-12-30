import {
  GPU_WAIT_MS,
  MAX_STALL_MS,
  RUN_FRAMES,
} from '../../packages/textscene-core/src/r3f/frameProfile/recordingLimits.ts';
import { PERFORMANCE_TESTIDS, SHOW_PERFORMANCE_STORAGE_KEY } from '../visual/preview/appContract.mjs';
import { viewStillOpening } from '../visual/previewServer.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';

export const PERFORMANCE_RUN_FIXTURE = 'unit-box-mesh.tscn';
const NEW_ISSUE_URL = 'https://github.com/Vortiago/textscene-inspector/issues/new';

/** One measurement window on a slow driver. */
export const RECORD_TIMEOUT_MS = 90_000;

// The panel scenario has a fixed CI budget even when a long opening frame skews the estimate.
const PANEL_TIMEOUT_MS = 4 * RECORD_TIMEOUT_MS;
// Allow for a slower run under load. Give per-call queries twice as much time.
const FRAME_ALLOWANCE = 2;
const DRAW_ALLOWANCE = 2 * FRAME_ALLOWANCE;
// Node fires a larger timeout after a single millisecond.
const MAX_TIMER_MS = 2 ** 31 - 1;

// At two frames a second two windows already take 120 s. Timing each draw can slow the second one.
export function panelRecordWaitMs(frameMs) {
  return Math.min(PANEL_TIMEOUT_MS, recordWaitMs(2 * RUN_FRAMES, frameMs));
}

/** Bound the wait per frame, so a long recording can finish on a slow device. */
export function recordWaitMs(frames, frameMs, { draws, waitForGpu } = {}) {
  const interval = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : 0;
  const allowance = draws ? DRAW_ALLOWANCE : FRAME_ALLOWANCE;
  const expected = frames * Math.min(MAX_STALL_MS, interval * allowance);
  const wait = Math.max(RECORD_TIMEOUT_MS, Math.ceil(expected));
  return Math.min(MAX_TIMER_MS, wait + (waitForGpu ? GPU_WAIT_MS : 0));
}

/** Short enough that the totals alone need scrolling, wide enough for the viewport help pill. */
const GATE_VIEWPORT = { width: 1024, height: 480 };

/** As `apps/textscene-web/public/_headers` sends it, so the run samples functions. */
const PROFILING_HEADERS = { 'Document-Policy': 'js-profiling' };

/* global window */
// `window` exists only in the browser that runs the init script.

/** Records a run from the Performance panel, and answers the issue link its Send offers. */
export const runPerformanceRunScenario = (browser, baseUrl) =>
  recordPerformanceRun(browser, baseUrl, {
    fixture: PERFORMANCE_RUN_FIXTURE,
    // Chrome gives a render worker no sampling profiler, so only the page fills the function table.
    params: { renderThread: 'page' },
    viewport: GATE_VIEWPORT,
    preparePanel: measureAndExpandPanel,
  });

/** Start a measured view before its first draw so the profile can include program builds. */
export function openTimedFixture(browser, baseUrl, { fixture, params = {}, viewport, deviceScaleFactor }) {
  return openFixture(browser, baseUrl, {
    fixture,
    params,
    viewport,
    deviceScaleFactor,
    label: 'performance run',
    initScripts: [[([key]) => window.localStorage.setItem(key, 'true'), [SHOW_PERFORMANCE_STORAGE_KEY]]],
    documentHeaders: PROFILING_HEADERS,
  });
}

/** Records a run of `fixture`, opened with the URL `params`, as the panel's Record run does. */
export async function recordPerformanceRun(browser, baseUrl, options) {
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, options);
  try {
    const loading = await viewStillOpening(page);
    if (loading) throw new Error(`[${options.fixture}] ${loading}`);
    const panel = page.getByTestId(PERFORMANCE_TESTIDS.overlay);
    const layout = await options.preparePanel?.(panel);
    return { ...(await recordedIssue(panel)), diagnostics, layout };
  } finally {
    await context.close();
  }
}

/** The other disclosure in the performance panel shows submitted geometry. */
export function resourceSummary(panel) {
  return panel.locator('summary', { hasText: /^Targets\b/ });
}

// The first timing window can precede the mesh, leaving the long 3D totals absent.
async function measureAndExpandPanel(panel) {
  await panel.getByText(/in frustum/).waitFor();
  await panel.getByTestId(PERFORMANCE_TESTIDS.steps).waitFor();
  const layout = await panel.evaluate((element) => ({
    width: element.clientWidth,
    contentWidth: element.scrollWidth,
    scrollTop: element.scrollTop,
    bottom: element.getBoundingClientRect().bottom,
    viewportHeight: element.ownerDocument.documentElement.clientHeight,
  }));
  // Playwright scrolls a button into view for a click. Check the user's wheel before that can happen.
  const page = panel.page();
  const cell = await panel.getByTestId(PERFORMANCE_TESTIDS.frameMs).boundingBox();
  await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height / 2);
  await page.mouse.wheel(0, layout.viewportHeight);
  const record = panel.getByRole('button', { name: 'Record run' });
  const reachedRecord = await page
    .waitForFunction(
      ([overlay, button, before]) => {
        const frame = overlay.getBoundingClientRect();
        const control = button.getBoundingClientRect();
        return overlay.scrollTop > before && control.top >= frame.top && control.bottom <= frame.bottom;
      },
      [await panel.elementHandle(), await record.elementHandle(), layout.scrollTop],
      { timeout: 5000 }
    )
    .then(
      () => true,
      () => false
    );
  await resourceSummary(panel).click();
  await panel.getByRole('region', { name: 'Render resources' }).waitFor();
  return { ...layout, reachedRecord };
}

/** The issue link the panel offers after a recorded run, or the reason it shows instead. */
async function recordedIssue(panel) {
  const frameMs = Number.parseFloat(await panel.getByTestId(PERFORMANCE_TESTIDS.frameMs).textContent());
  await panel.getByRole('button', { name: 'Record run' }).click();
  const send = panel.getByRole('link', { name: 'Send to GitHub' });
  const failure = panel.getByRole('alert');
  await send.or(failure).waitFor({ timeout: panelRecordWaitMs(frameMs) });
  const issueUrl = (await send.count()) > 0 ? await send.getAttribute('href') : null;
  const reason = issueUrl ? null : await failure.textContent();
  return { issueUrl, reason };
}

export function recordingProblem(title, body) {
  if (title.endsWith(', partial')) return 'the recording stopped early';
  const frames = body.match(/\bover\s+(\d+)\s+frames\b/)?.[1];
  const draws = body.match(/\bsecond recording of\s+(\d+)\s+frames\b/)?.[1];
  if (Number(frames) !== RUN_FRAMES || Number(draws) !== RUN_FRAMES)
    return `expected ${RUN_FRAMES} frames in each window, got ${frames ?? 'none'} and ${draws ?? 'none'}`;
  return null;
}

/** Records the scenario's claims on `gate`. */
export function checkPerformanceRun(gate, { issueUrl, reason, diagnostics, layout }) {
  gate.check(layout.reachedRecord, '[performance run] a wheel over the totals cannot reach Record run');
  gate.check(
    layout.contentWidth <= layout.width,
    `[performance run] ${layout.contentWidth}px of totals in a ${layout.width}px panel`
  );
  gate.check(
    layout.bottom <= layout.viewportHeight,
    `[performance run] panel ends at ${layout.bottom}px in a ${layout.viewportHeight}px viewport`
  );
  gate.check(issueUrl, `[performance run] expected a Send link, got the failure "${reason}"`);
  checkDiagnostics(gate, '[performance run]', diagnostics);
  if (!issueUrl) return;
  const url = new URL(issueUrl);
  const title = url.searchParams.get('title') ?? '';
  const body = url.searchParams.get('body') ?? '';
  gate.check(
    `${url.origin}${url.pathname}` === NEW_ISSUE_URL,
    `[performance run] expected a link to ${NEW_ISSUE_URL}, got ${url.origin}${url.pathname}`
  );
  gate.check(title.startsWith('Performance run: '), `[performance run] expected a run title, got "${title}"`);
  const problem = recordingProblem(title, body);
  gate.check(problem === null, `[performance run] ${problem}`);
  gate.check(body.includes('in frustum'), '[performance run] the issue is missing the 3D visibility counts');
  gate.check(
    body.includes('| Step | CPU ms | GPU ms | Draws | Runs | Triangles | Lines | Points |') &&
      body.includes('| Step | Object or call | Material or buffers |'),
    `[performance run] expected the step and draw tables in the issue body, got "${body.slice(0, 200)}"`
  );
  const functions = body.slice(body.indexOf('## Functions'));
  gate.check(
    functions.includes('| Own ms | Total ms | Function | Source |'),
    `[performance run] expected the function table in the issue body, got "${functions.slice(0, 200)}"`
  );
}

export const measurePerformanceRun = ({ issueUrl, layout }) =>
  `performance run  panel=${layout.contentWidth}/${layout.width}px  issue-url-length=${issueUrl?.length ?? 'none'}`;
