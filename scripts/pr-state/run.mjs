#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, parseNameStatus } from '../githooks/changes.mjs';
import { PLAIN_DIFF } from '../gitDiff.mjs';
import { readGitHub } from '../readGitHub.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readIssue } from '../scope-cuts/readIssues.mjs';
import { UNOWNED_CUT_HINT } from '../scope-cuts/scopeCuts.mjs';
import { coreTestOnlyExports, KEPT_TEST_ONLY_EXPORTS } from '../testOnlyExports.core.mjs';
import {
  closedIssueNumbers,
  EXEMPTION_TABLES,
  hasPassedReview,
  parseCheckRuns,
  parseClaudeReview,
  parseCodexReview,
  parsePullRequest,
  parseStartupFailures,
  prStateReport,
  unownedLimitLines,
  unownedScopeCutsOf,
} from './prState.mjs';

/** A pull request into a feature branch passes that branch as `--base`. */
const DEFAULT_BASE = 'origin/main';

/** One `<name>\t<result>\t<start time>` line for each run: the conclusion, or the status of a run in progress. */
const CHECK_RUN_LINES = '.check_runs[] | [.name, .conclusion // .status, .started_at] | @tsv';

/** Pull request `number` with the checks of its head, read through the `gh` CLI. */
function readPullRequest(number) {
  if (!/^\d+$/.test(number)) throw new Error(`expected a pull request number for --pr, got "${number}"`);
  const pullRequest = parsePullRequest(readGitHub(`repos/{owner}/{repo}/pulls/${number}`));
  const checkRuns = readGitHub(
    `repos/{owner}/{repo}/commits/${pullRequest.headSha}/check-runs`,
    '--paginate',
    '--jq',
    CHECK_RUN_LINES
  );
  const comments = readGitHub(`repos/{owner}/{repo}/issues/${number}/comments`, '--paginate', '--slurp');
  return {
    ...pullRequest,
    startupFailures: readStartupFailures(pullRequest.headSha),
    checks: parseCheckRuns(checkRuns),
    claudeReview: parseClaudeReview(checkRuns),
    codexReview: parseCodexReview(comments),
    closedIssues: closedIssueNumbers(pullRequest.body).flatMap(readIssue),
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

function writeReport(report, file) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, report);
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
    hasUncommittedChanges: git('status', '--porcelain') !== '',
  };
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
const change = {
  ...readBranchChange(values.base),
  unkeptTestOnlyExports: unkeptTestOnlyExports(),
  pullRequest: values.pr === undefined ? undefined : readPullRequest(values.pr),
};
const report = prStateReport(change);
process.stdout.write(report);
if (values.out !== undefined) writeReport(report, values.out);
if (change.pullRequest && !hasPassedReview(change.pullRequest)) {
  console.error('No review passed on the head: add the `claude-review` label, or comment `@codex review`.');
  process.exitCode = 1;
}
if (change.pullRequest && unownedLimitLines(change).length > 0) {
  console.error('A limit line has no owner: name its file beside an issue number or "no issue" in the body.');
  process.exitCode = 1;
}
if (change.pullRequest && unownedScopeCutsOf(change).length > 0) {
  console.error(UNOWNED_CUT_HINT);
  process.exitCode = 1;
}
