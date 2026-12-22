#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, parseNameStatus, treeHolds } from '../githooks/changes.mjs';
import { PLAIN_DIFF } from '../gitDiff.mjs';
import { readGitHub } from '../readGitHub.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { reviewedCode } from '../review-local/reviewedCode.mjs';
import { readReviewLog } from '../review-local/reviewLogFile.mjs';
import { readIssue } from '../scope-cuts/readIssues.mjs';
import { UNOWNED_CUT_HINT } from '../scope-cuts/scopeCuts.mjs';
import { coreTestOnlyExports, KEPT_TEST_ONLY_EXPORTS } from '../testOnlyExports.core.mjs';
import { passedCases, vitestRuns } from './namedTests.mjs';
import {
  closedIssueNumbers,
  EXEMPTION_TABLES,
  hasPassedReview,
  parseCheckRuns,
  parseCodexReview,
  parsePullRequest,
  parseStartupFailures,
  prStateReport,
  unownedLimitLines,
  unownedScopeCutsOf,
} from './prState.mjs';
import { parseReviewComments } from './reviewFindings.mjs';
import { reviewGaps, reviewRecord, reviewRecordReport } from './reviewRecord.mjs';
import { handWrittenPart, stateFile, stateTables, withEveryTable } from './stateTables.mjs';
import { gitFacts, testsNamedIn } from './tableFacts.mjs';

/** A pull request into a feature branch passes that branch as `--base`. */
const DEFAULT_BASE = 'origin/main';

/** One `<name>\t<result>\t<start time>` line for each run: the conclusion, or the status of a run in progress. */
const CHECK_RUN_LINES = '.check_runs[] | [.name, .conclusion // .status, .started_at] | @tsv';

/** Pull request `number` with the checks of its head, read through the `gh` CLI. */
function readPullRequest(number) {
  if (!/^\d+$/.test(number)) throw new Error(`expected a pull request number for --pr, got "${number}"`);
  const pullRequest = parsePullRequest(readGitHub(`repos/{owner}/{repo}/pulls/${number}`));
  const checkRuns = `repos/{owner}/{repo}/commits/${pullRequest.headSha}/check-runs`;
  const comments = `repos/{owner}/{repo}/issues/${number}/comments?per_page=100`;
  const reviewComments = `repos/{owner}/{repo}/pulls/${number}/comments?per_page=100`;
  return {
    ...pullRequest,
    startupFailures: readStartupFailures(pullRequest.headSha),
    checks: parseCheckRuns(readGitHub(checkRuns, '--paginate', '--jq', CHECK_RUN_LINES)),
    codexReview: parseCodexReview(readGitHub(comments, '--paginate', '--slurp')),
    closedIssues: closedIssueNumbers(pullRequest.body).flatMap(readIssue),
    findings: parseReviewComments(
      readGitHub(reviewComments, '--paginate', '--slurp'),
      pullRequest.reviewCommentCount
    ),
  };
}

function readStartupFailures(headSha) {
  const runs = `repos/{owner}/{repo}/actions/runs?head_sha=${headSha}&status=startup_failure`;
  let text;
  try {
    text = readGitHub(runs, '--paginate', '--slurp');
  } catch {
    // A token can read checks but lack Actions access. Keep the rest of the report available.
    return null;
  }
  return parseStartupFailures(text);
}

/** Each Markdown file the change adds or edits, read from the working tree. */
function readChangedDocuments(nameStatus) {
  return parseNameStatus(nameStatus)
    .changed.filter((path) => path.endsWith('.md'))
    .map((path) => ({ path, text: readFileSync(resolve(REPO_ROOT, path), 'utf8') }));
}

function writeState(text, file) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Started with node, since a shell of Windows would read the bars of a name pattern as pipes. */
const VITEST = join(REPO_ROOT, 'node_modules/vitest/vitest.mjs');

function runVitest(args) {
  const directory = mkdtempSync(join(tmpdir(), 'pr-state-'));
  try {
    const results = join(directory, 'vitest.json');
    const command = [VITEST, 'run', '--reporter=json', `--outputFile=${results}`, ...args];
    const { error, stderr } = spawnSync(process.execPath, command, { cwd: REPO_ROOT, encoding: 'utf8' });
    if (!existsSync(results)) throw new Error(`run the tests the tables name: ${error?.message ?? stderr}`);
    return passedCases(readFileSync(results, 'utf8'), REPO_ROOT);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** The cases of `references` that pass, read from vitest: a title in the source proves no pass. */
function runNamedTests(references) {
  const present = references.filter(({ path }) => existsSync(resolve(REPO_ROOT, path)));
  return new Map(vitestRuns(present).flatMap((args) => [...runVitest(args)]));
}

function readReviewRecord({ base, head, pullRequest }, handWritten) {
  const tables = stateTables(handWritten);
  return reviewRecord({
    tables,
    githubFindings: pullRequest.findings,
    log: readReviewLog(head.branch),
    reviewed: reviewedCode(base.sha, head.sha),
    facts: {
      ...gitFacts({ base: base.sha, head: head.sha }),
      passedCases: runNamedTests(testsNamedIn(tables)),
      scripts: Object.keys(JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')).scripts),
    },
  });
}

/** A table that moved would leave its edits out of the report with no sign, so a missing one stops the run. */
function assertExemptionTablesExist() {
  for (const path of EXEMPTION_TABLES.keys()) {
    if (!existsSync(resolve(REPO_ROOT, path))) {
      throw new Error(`expected the exemption table ${path}, found no such file: update EXEMPTION_TABLES`);
    }
  }
}

/** The committed change, and whether the working tree has moved past the head commit the report names. */
function readBranchChange(baseRef) {
  const headSha = git('rev-parse', 'HEAD');
  const baseSha = git('merge-base', headSha, baseRef);
  const nameStatus = git('diff', '--name-status', '--no-renames', baseSha, headSha);
  return {
    head: { sha: headSha, branch: git('rev-parse', '--abbrev-ref', 'HEAD') },
    base: { ref: baseRef, sha: baseSha },
    nameStatus,
    documents: readChangedDocuments(nameStatus),
    diff: git('diff', '-U0', ...PLAIN_DIFF, baseSha, headSha),
    hasUncommittedChanges: !treeHolds('HEAD'),
  };
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function failOnPullRequestGaps(change) {
  if (!hasPassedReview(change.pullRequest)) {
    fail('No review passed on the head: add the `claude-review` label, or comment `@codex review`.');
  }
  if (unownedLimitLines(change).length > 0) {
    fail('A limit line has no owner: name its file beside an issue number or "no issue" in the body.');
  }
  if (unownedScopeCutsOf(change).length > 0) fail(UNOWNED_CUT_HINT);
}

function unkeptTestOnlyExports() {
  return coreTestOnlyExports().filter((id) => !KEPT_TEST_ONLY_EXPORTS.includes(id));
}

assertExemptionTablesExist();
const { values } = parseArgs({
  options: {
    base: { type: 'string', default: DEFAULT_BASE },
    pr: { type: 'string' },
    out: { type: 'string' },
  },
});
if (values.pr !== undefined && values.out === undefined) {
  throw new Error(
    'expected --out beside --pr: its file holds the tables of the family and of the review findings'
  );
}
const change = {
  ...readBranchChange(values.base),
  unkeptTestOnlyExports: unkeptTestOnlyExports(),
  pullRequest: values.pr === undefined ? undefined : readPullRequest(values.pr),
};
const written = values.out !== undefined && existsSync(values.out) ? readFileSync(values.out, 'utf8') : '';
const handWritten = withEveryTable(handWrittenPart(written));
const record = change.pullRequest && readReviewRecord(change, handWritten);
const report = [prStateReport(change), ...(record ? [reviewRecordReport(record)] : [])].join('\n');
process.stdout.write(report);
if (values.out !== undefined) writeState(stateFile(report, handWritten), values.out);
if (change.pullRequest) {
  failOnPullRequestGaps(change);
  reviewGaps(record, change).forEach(fail);
}
