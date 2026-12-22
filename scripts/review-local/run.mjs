#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { PLAIN_DIFF } from '../gitDiff.mjs';
import { git, parseNameStatus, treeHolds } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changedLineTest } from './changedLines.mjs';
import { answerOf } from './claudeSession.mjs';
import { groupFiles } from './fileGroups.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { localFindings, logWith, runsOf, unreviewedFiles } from './reviewLog.mjs';
import { readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import { parseReviewAnswer, REVIEW_BAR_FETCH, reviewArguments, reviewPrompt } from './reviewSession.mjs';

const GITHUB_REVIEW = '.github/workflows/claude-review.yml';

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

/** @param {import('./reviewLog.mjs').ReviewRun} run - the run that each reference names. */
function printGroup(run, group) {
  const { index, files, findings } = group;
  console.log(`\nGroup ${index}: ${files.length} files, ${findings.length} findings.`);
  localFindings([{ ...run, groups: [group] }]).forEach(({ ref, place, summary }, position) => {
    const { severity, scenario } = findings[position];
    console.log(`- ${ref} ${severity} ${place} ${summary}${scenario ? `\n  ${scenario}` : ''}`);
  });
}

/** A new commit message changes no file, so the log still names what the review read. */
const isTreeAsRead = ({ tree }) => treeHolds('HEAD') && git('rev-parse', 'HEAD^{tree}') === tree;

/** Read again just before the write: another group can have finished since. */
function logGroup(branch, code, reviewed) {
  const log = logWith(readReviewLog(branch), code, reviewed);
  writeReviewLog(branch, log);
  const [run] = runsOf(log, code);
  return { run, group: run.groups.at(-1) };
}

function report(branch, code, reviewed) {
  if (!isTreeAsRead(code)) {
    printGroup(code, reviewed);
    throw new Error(`the working tree is no longer the one of ${code.commit}, so the log leaves it out`);
  }
  const { run, group } = logGroup(branch, code, reviewed);
  printGroup(run, group);
}

async function reviewGroup(files, index, { code, args, isOnChangedLine }) {
  const prompt = reviewPrompt({ base: code.base, head: code.commit, files });
  const findings = parseReviewAnswer(await answerOf({ args, prompt, limitMs: SESSION_LIMIT_MS }));
  return {
    index,
    files,
    findings: findings.map((finding) => ({ ...finding, isOnAddedLine: isOnChangedLine(finding) })),
  };
}

const { values } = parseArgs({ options: { base: { type: 'string', default: 'origin/main' } } });
if (!treeHolds('HEAD')) {
  throw new Error('expected a clean working tree, since the log names the code by its commit: commit first');
}
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const { code, files } = reviewedCode(git('merge-base', 'HEAD', values.base), git('rev-parse', 'HEAD'));
const session = {
  code,
  args: reviewArguments(readFileSync(join(REPO_ROOT, GITHUB_REVIEW), 'utf8'), branch),
  isOnChangedLine: changedLineTest(
    parseNameStatus(git('diff', '--name-status', '--no-renames', code.base, code.commit)),
    git('diff', '-U0', '--no-renames', ...PLAIN_DIFF, code.base, code.commit)
  ),
};
const groups = groupFiles(files).map((group, position) => ({ group, index: position + 1 }));
const log = readReviewLog(branch);
const open = groups.filter(({ group }) => unreviewedFiles(log, code, group).length > 0);
for (const run of runsOf(log, code)) run.groups.forEach((group) => printGroup(run, group));
console.log(
  `Reviewing ${open.flatMap(({ group }) => group).length} of ${files.length} files of ${code.commit} in ${open.length} of ${groups.length} groups.`
);
if (open.length > 0) fetchReviewBar();

await Promise.all(
  open.map(async ({ group, index }) => {
    try {
      report(branch, code, await reviewGroup(group, index, session));
    } catch (error) {
      console.error(`\nGroup ${index} is not reviewed, run the command again for it: ${error.message}`);
      process.exitCode = 1;
    }
  })
);
