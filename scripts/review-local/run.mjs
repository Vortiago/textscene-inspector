#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { addedLines, PLAIN_DIFF } from '../gitDiff.mjs';
import { git, treeHolds } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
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
    git(...REVIEW_BAR_FETCH);
  } catch (error) {
    throw new Error(`fetch the default branch, which holds REVIEW.md: ${error.message}`, { cause: error });
  }
}

/** Tells the lines the change adds from the ones it left alone, for the findings of a review. */
function addedLineTest({ base, commit }) {
  const added = new Set(
    addedLines(git('diff', '-U0', '--no-renames', ...PLAIN_DIFF, base, commit)).map(
      ({ path, line }) => `${path}:${line}`
    )
  );
  return ({ path, line }) => line === null || added.has(`${path}:${line}`);
}

/** @param {import('./reviewLog.mjs').ReviewRun} run - the logged run of the group, which names its findings. */
function printGroup(run, { index, files, findings }) {
  console.log(`\nGroup ${index}: ${files.length} files, ${findings.length} findings.`);
  localFindings([{ ...run, groups: [{ index, findings }] }]).forEach(({ ref, place, summary }, position) => {
    const { severity, scenario } = findings[position];
    console.log(`- ${ref} ${severity} ${place} ${summary}${scenario ? `\n  ${scenario}` : ''}`);
  });
}

/** Read again just before the write: another group can have finished since. */
function logGroup(branch, code, reviewed) {
  if (!treeHolds(code.commit)) {
    throw new Error(
      `expected the working tree of ${code.commit}, which the review read, and it changed since`
    );
  }
  const log = logWith(readReviewLog(branch), code, reviewed);
  writeReviewLog(branch, log);
  return runsOf(log, code)[0];
}

async function reviewGroup(files, index, { code, args, isOnAddedLine }) {
  const prompt = reviewPrompt({ base: code.base, head: code.commit, files });
  const findings = parseReviewAnswer(await answerOf({ args, prompt, limitMs: SESSION_LIMIT_MS }));
  return {
    index,
    files,
    findings: findings.map((finding) => ({ ...finding, isOnAddedLine: isOnAddedLine(finding) })),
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
  isOnAddedLine: addedLineTest(code),
};
const groups = groupFiles(files).map((group, position) => ({ group, index: position + 1 }));
const log = readReviewLog(branch);
const open = groups.filter(({ group }) => unreviewedFiles(log, code, group).length > 0);
console.log(
  `Reviewing ${files.length} files of ${code.commit} in ${open.length} of ${groups.length} groups.`
);
if (open.length > 0) fetchReviewBar();

await Promise.all(
  open.map(async ({ group, index }) => {
    try {
      const reviewed = await reviewGroup(group, index, session);
      printGroup(logGroup(branch, code, reviewed), reviewed);
    } catch (error) {
      console.error(`\nGroup ${index} is not reviewed, run the command again for it: ${error.message}`);
      process.exitCode = 1;
    }
  })
);
