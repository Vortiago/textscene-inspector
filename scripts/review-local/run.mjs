#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, readAt, treeHolds } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readChangedLines } from './changedLines.mjs';
import { answerOf } from './claudeSession.mjs';
import { groupFiles } from './fileGroups.mjs';
import { openFiles } from './openFiles.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { localFindings, reviewOf } from './reviewLog.mjs';
import { readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import { readAnswer, readRound, removeRound, saveRound, writeRound } from './reviewRound.mjs';
import {
  parseReview,
  parseReviewAnswer,
  REVIEW_BAR_FETCH,
  reviewArguments,
  reviewBar,
  reviewPrompt,
  subagentPrompt,
} from './reviewSession.mjs';
import { assertSessionFilesUnchanged } from './sessionFiles.mjs';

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

/** @param {import('./reviewLog.mjs').LocalFinding[]} findings */
function print(findings) {
  for (const { ref, severity, place, summary, scenario } of findings)
    console.log(`- ${ref} ${severity} ${place} ${summary}${scenario ? `\n  ${scenario}` : ''}`);
}

/** A new commit message changes no file, so the log still names what the review read. */
const isTreeAsRead = ({ tree }) => treeHolds('HEAD') && git('rev-parse', 'HEAD^{tree}') === tree;

const notAsRead = ({ commit }) =>
  new Error(`the working tree is no longer the one of ${commit}, so the log leaves it out`);

/** Prints first: a review that no log can hold is not lost. */
function report(branch, code, review) {
  const findings = localFindings([review]);
  console.log(`\n${review.files.length} files, ${findings.length} findings.`);
  print(findings);
  if (!isTreeAsRead(code)) throw notAsRead(code);
  // Read again just before the write: another group can have finished since.
  writeReviewLog(branch, [...readReviewLog(branch), review]);
}

const groupPaths = (files) => files.map(({ path }) => path).join(', ');

/** Each group in a session of the `claude` CLI, side by side. */
async function reviewInSessions(branch, code, groups) {
  const args = reviewArguments(readAt(code.base, GITHUB_REVIEW), branch);
  const session = { code, isOnChangedLine: readChangedLines(code.base, code.commit) };
  await Promise.all(
    groups.map(async (files) => {
      try {
        const prompt = reviewPrompt({ base: code.base, head: code.commit, files });
        const answer = await answerOf({ args, prompt, limitMs: SESSION_LIMIT_MS });
        report(branch, code, reviewOf(files, parseReviewAnswer(answer), session));
      } catch (error) {
        console.error(`\nRun the command again for ${groupPaths(files)}: ${error.message}`);
        process.exitCode = 1;
      }
    })
  );
}

/** One prompt for each group, which the thread gives to a subagent of its own. */
function writePrompts(branch, code, groups) {
  const bar = reviewBar(readAt(code.base, GITHUB_REVIEW), branch);
  const root = git('rev-parse', '--show-toplevel');
  const prompts = groups.map((files) => ({
    files,
    prompt: subagentPrompt({ bar, root, base: code.base, head: code.commit, files }),
  }));
  const round = writeRound(branch, code, prompts);
  console.log(
    '\nGive the text of each prompt to a `local-review` subagent of its own, all at once, from the repository root.',
    'Save the last message of each, whole, in the answer file of its prompt. Then run `pnpm review:local --answers`.'
  );
  for (const { prompt, answer } of round.groups) console.log(`- ${prompt}\n  ${answer}`);
}

/** Logs each group whose subagent answered, and keeps the others for the next run. */
function readAnswers(branch) {
  const round = readRound(branch);
  if (!isTreeAsRead(round.code)) throw notAsRead(round.code);
  const session = { code: round.code, isOnChangedLine: readChangedLines(round.code.base, round.code.commit) };
  const left = round.groups.filter((group) => {
    try {
      report(branch, round.code, reviewOf(group.files, parseReview(readAnswer(group)), session));
      return false;
    } catch (error) {
      console.error(
        `\nGive ${group.prompt} to a new subagent, for ${groupPaths(group.files)}: ${error.message}`
      );
      return true;
    }
  });
  if (left.length === 0) return removeRound(branch);
  saveRound(branch, { ...round, groups: left });
  process.exitCode = 1;
}

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'origin/main' },
    'trust-branch': { type: 'boolean' },
    prompts: { type: 'boolean' },
    answers: { type: 'boolean' },
  },
});
if (values.prompts && values.answers) throw new Error('expected --prompts or --answers, got both');
if (!treeHolds('HEAD')) {
  throw new Error('expected a clean working tree, since the log names the code by its commit: commit first');
}
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
if (values.answers) {
  readAnswers(branch);
} else {
  const { code, files } = reviewedCode(git('merge-base', 'HEAD', values.base), git('rev-parse', 'HEAD'));
  if (!values['trust-branch']) assertSessionFilesUnchanged(code.base);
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
  if (values.prompts) writePrompts(branch, code, groups);
  else await reviewInSessions(branch, code, groups);
}
