/** Records a run from the Performance panel and reads the GitHub issue its Send link fills in. */
import { PERFORMANCE_TESTIDS, SHOW_PERFORMANCE_STORAGE_KEY } from '../visual/preview/appContract.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture } from './openFixture.mjs';

export const PERFORMANCE_RUN_FIXTURE = 'unit-box-mesh.tscn';
const NEW_ISSUE_URL = 'https://github.com/Vortiago/textscene-inspector/issues/new';

/** Two recordings of 120 frames each, at the few frames a second of a software GPU on CI. */
const RECORD_TIMEOUT_MS = 90_000;

/* global window */
// `window` exists only in the browser that runs the init script.

export async function runPerformanceRunScenario(browser, baseUrl) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: PERFORMANCE_RUN_FIXTURE,
    label: 'performance run',
    initScripts: [[([key]) => window.localStorage.setItem(key, 'true'), [SHOW_PERFORMANCE_STORAGE_KEY]]],
  });
  const panel = page.getByTestId(PERFORMANCE_TESTIDS.overlay);
  await panel.getByRole('button', { name: 'Record run' }).click();
  const send = panel.getByRole('link', { name: 'Send to GitHub' });
  const failure = panel.getByRole('alert');
  await send.or(failure).waitFor({ timeout: RECORD_TIMEOUT_MS });
  const isSent = (await send.count()) > 0;
  const issueUrl = isSent ? await send.getAttribute('href') : null;
  const reason = isSent ? null : await failure.textContent();
  await context.close();
  return { issueUrl, reason, diagnostics };
}

/** Records the scenario's claims on `gate`. */
export function checkPerformanceRun(gate, { issueUrl, reason, diagnostics }) {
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
  gate.check(
    body.includes('| Step | CPU ms | GPU ms | Draws | Runs |') && body.includes('timed each draw'),
    `[performance run] expected the step and draw tables in the issue body, got "${body.slice(0, 200)}"`
  );
}

export const measurePerformanceRun = ({ issueUrl }) =>
  `performance run  issue-url-length=${issueUrl?.length ?? 'none'}`;
