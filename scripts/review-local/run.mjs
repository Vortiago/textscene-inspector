#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, readAt, treeHolds } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readChangedLines } from './changedLines.mjs';
import { answerOf } from './claudeSession.mjs';
import { groupFiles } from './fileGroups.mjs';
import { openFiles } from './openFiles.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { localFindings, reviewOf, unreviewedFiles } from './reviewLog.mjs';
import { readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import {
  readAnswer,
  readRound,
  removeAnswer,
  removeRound,
  waitingAnswers,
  writeRound,
} from './reviewRound.mjs';
import {
  parseReviewAnswer,
  parseSubagentReview,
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

const sessionOf = (code) => ({ code, isOnChangedLine: readChangedLines(code.base, code.commit) });

/** Each group in a session of the `claude` CLI, side by side. */
async function reviewInSessions(branch, code, groups) {
  const args = reviewArguments(readAt(code.base, GITHUB_REVIEW), branch);
  const session = sessionOf(code);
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

const isLogged =
  (log) =>
  ({ files }) =>
    unreviewedFiles(log, files).length === 0;

/** A new round, and the end of the last one, would remove its saved answers unread. */
function assertNoWaitingAnswer(branch, code, log) {
  const waiting = waitingAnswers(branch, code.tree, isLogged(log));
  if (waiting.length === 0) return;
  throw new Error(
    `expected no answer that waits for \`pnpm review:local --answers\`, found ${waiting.join(', ')}: ` +
      `run it first, or remove ${dirname(waiting[0])} to drop them`
  );
}

/** One prompt for each group, which the thread gives to a subagent of its own. */
function writePrompts(branch, code, groups) {
  const bar = reviewBar(readAt(code.base, GITHUB_REVIEW), branch);
  const promptOf = (files, answer) =>
    subagentPrompt({ bar, root: REPO_ROOT, answer, base: code.base, head: code.commit, files });
  const round = writeRound(branch, code, groups, promptOf);
  console.log(
    '\nStart a `local-review` subagent for each prompt, all at once, and give it the path of its prompt.',
    'Each saves its answer beside its prompt. When every subagent has ended, run `pnpm review:local --answers`.'
  );
  for (const { prompt } of round.groups) console.log(`- ${prompt}`);
}

/** Nothing for a group that it logs, else the next step for that group. */
function logAnswer(branch, code, session, group) {
  const answer = readAnswer(group);
  if (answer === undefined) {
    return `No answer in ${group.answer} yet: wait for its subagent to end, or start a new one for ${group.prompt}`;
  }
  let findings;
  try {
    findings = parseSubagentReview(answer);
  } catch (error) {
    removeAnswer(group);
    return `Start a new subagent for ${group.prompt}: ${error.message}`;
  }
  report(branch, code, reviewOf(group.files, findings, session));
  return undefined;
}

/** An error keeps the answer of its group for the next run, and leaves the other groups to log. */
function tryLogAnswer(branch, code, session, group) {
  try {
    return logAnswer(branch, code, session, group);
  } catch (error) {
    return `Its answer waits for the next \`pnpm review:local --answers\`: ${error.message}`;
  }
}

/** Logs each group whose subagent answered. The log holds the groups done, so a new run skips them. */
function logAnswers(branch) {
  const round = readRound(branch);
  if (!isTreeAsRead(round.code)) {
    throw new Error(`${notAsRead(round.code).message}: run \`pnpm review:local --prompts\` for a new round`);
  }
  const log = readReviewLog(branch);
  const session = sessionOf(round.code);
  let isRoundDone = true;
  for (const group of round.groups.filter((group) => !isLogged(log)(group))) {
    const nextStep = tryLogAnswer(branch, round.code, session, group);
    if (nextStep === undefined) continue;
    console.error(`\nFor ${groupPaths(group.files)}: ${nextStep}`);
    isRoundDone = false;
  }
  if (isRoundDone) removeRound(branch);
  else process.exitCode = 1;
}

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    'trust-branch': { type: 'boolean' },
    prompts: { type: 'boolean' },
    answers: { type: 'boolean' },
  },
});
if (values.prompts && values.answers) throw new Error('expected --prompts or --answers, got both');
const unreadByAnswers = ['base', 'trust-branch'].filter((flag) => values[flag] !== undefined);
if (values.answers && unreadByAnswers.length > 0) {
  throw new Error(
    `expected no --base or --trust-branch with --answers, which reads the base of its round and starts no session, got --${unreadByAnswers.join(' --')}`
  );
}
if (!treeHolds('HEAD')) {
  throw new Error('expected a clean working tree, since the log names the code by its commit: commit first');
}
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
if (values.answers) {
  logAnswers(branch);
} else {
  const { code, files } = reviewedCode(
    git('merge-base', 'HEAD', values.base ?? 'origin/main'),
    git('rev-parse', 'HEAD')
  );
  if (!values['trust-branch']) assertSessionFilesUnchanged(code.base);
  const log = readReviewLog(branch);
  if (values.prompts) assertNoWaitingAnswer(branch, code, log);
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
  if (open.length === 0) {
    // A plain run leaves the round alone, so its answers still wait for --answers.
    if (values.prompts) removeRound(branch);
    console.log('No file waits for a review, so no session or subagent is needed.');
  } else {
    fetchReviewBar();
    if (values.prompts) writePrompts(branch, code, groups);
    else await reviewInSessions(branch, code, groups);
  }
}
