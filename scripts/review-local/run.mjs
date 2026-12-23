#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, treeHolds } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readChangedLines } from './changedLines.mjs';
import { answerOf } from './claudeSession.mjs';
import { groupFiles } from './fileGroups.mjs';
import { openFiles } from './openFiles.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { localFindings } from './reviewLog.mjs';
import { readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import { parseReviewAnswer, REVIEW_BAR_FETCH, reviewArguments, reviewPrompt } from './reviewSession.mjs';
import { assertSessionFilesUnchanged } from './sessionFiles.mjs';

const GITHUB_REVIEW = '.github/workflows/claude-review.yml';

const readRepoFile = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');

/** The limit of the GitHub review's job. A session past it is stuck. */
const SESSION_LIMIT_MS = 30 * 60 * 1000;

/** The sessions start together, and two fetches of one ref at a time can fail on its lock. */
function fetchReviewBar() {
  try {
    execFileSync('git', REVIEW_BAR_FETCH, { cwd: REPO_ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (error) {
    throw new Error(`fetch the default branch, which holds REVIEW.md: ${error.stderr}`, { cause: error });
  }
}

/** @param {import('./reviewLog.mjs').LocalFinding[]} findings */
function print(findings) {
  for (const { ref, severity, place, summary, scenario } of findings)
    console.log(`- ${ref} ${severity} ${place} ${summary}${scenario ? `\n  ${scenario}` : ''}`);
}

/** A new commit message changes no file, so the log still names what the review read. */
const isTreeAsRead = ({ tree }) => treeHolds('HEAD') && git('rev-parse', 'HEAD^{tree}') === tree;

/** Prints first: a review that no log can hold is not lost. */
function report(branch, code, review) {
  const findings = localFindings([review]);
  console.log(`\n${review.files.length} files, ${findings.length} findings.`);
  print(findings);
  if (!isTreeAsRead(code)) {
    throw new Error(`the working tree is no longer the one of ${code.commit}, so the log leaves it out`);
  }
  // Read again just before the write: another group can have finished since.
  writeReviewLog(branch, [...readReviewLog(branch), review]);
}

async function reviewFiles(files, { code: { base, commit }, args, isOnChangedLine }) {
  const prompt = reviewPrompt({ base, head: commit, files });
  const findings = parseReviewAnswer(await answerOf({ args, prompt, limitMs: SESSION_LIMIT_MS }));
  return {
    base,
    commit,
    files: files.map(({ path, edit }) => ({ path, edit })),
    findings: findings.map((finding) => ({ ...finding, isOnChangedLine: isOnChangedLine(finding) })),
  };
}

const { values } = parseArgs({
  options: { base: { type: 'string', default: 'origin/main' }, 'trust-branch': { type: 'boolean' } },
});
if (!treeHolds('HEAD')) {
  throw new Error('expected a clean working tree, since the log names the code by its commit: commit first');
}
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const { code, files } = reviewedCode(git('merge-base', 'HEAD', values.base), git('rev-parse', 'HEAD'));
if (!values['trust-branch']) assertSessionFilesUnchanged(code.base);
const session = {
  code,
  args: reviewArguments(readRepoFile(GITHUB_REVIEW), branch),
  isOnChangedLine: readChangedLines(code.base, code.commit),
};
const log = readReviewLog(branch);
const open = openFiles(code, log);
const groups = groupFiles(open);
const fixes = open.filter(({ from }) => from !== code.base).length;
const earlier = localFindings(log).filter(({ needsRow }) => needsRow);
console.log(
  `${earlier.length} important and pre-existing findings of earlier reviews, which a fix may have closed.`
);
print(earlier);
console.log(
  `Reviewing ${open.length} of ${files.length} files of ${code.commit} in ${groups.length} groups, ${fixes} of them only since their last review.`
);
if (open.length > 0) fetchReviewBar();

await Promise.all(
  groups.map(async (group) => {
    try {
      report(branch, code, await reviewFiles(group, session));
    } catch (error) {
      const paths = group.map(({ path }) => path).join(', ');
      console.error(`\nRun the command again for ${paths}: ${error.message}`);
      process.exitCode = 1;
    }
  })
);
