#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { addedLines, PLAIN_DIFF } from '../gitDiff.mjs';
import { git } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { groupFiles } from './fileGroups.mjs';
import { reviewedCode } from './reviewedCode.mjs';
import { localFindings, logWith, unreviewedFiles } from './reviewLog.mjs';
import { readReviewLog, writeReviewLog } from './reviewLogFile.mjs';
import { parseReviewAnswer, reviewArguments, reviewPrompt } from './reviewSession.mjs';

const GITHUB_REVIEW = '.github/workflows/claude-review.yml';

/** The limit of the GitHub review's job. A session past it is stuck. */
const SESSION_LIMIT_MS = 30 * 60 * 1000;

/** The answer of one Claude session, started in the repository root for `/code-review` to find REVIEW.md. */
async function runSession(args, prompt) {
  const session = spawn('claude', args, {
    cwd: REPO_ROOT,
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: SESSION_LIMIT_MS,
  });
  const failedToStart = new Promise((_, reject) => session.on('error', reject));
  session.stdin.end(prompt);
  return Promise.race([text(session.stdout), failedToStart]);
}

/** Tells the lines the change adds from the ones it left alone, for the findings of a review. */
function addedLineTest({ base, commit }) {
  const added = new Set(
    addedLines(git('diff', '-U0', '--no-renames', ...PLAIN_DIFF, base, commit)).map(
      ({ path, line }) => `${path}:${line}`
    )
  );
  return ({ path, line }) => added.has(`${path}:${line}`);
}

function printFindings(run, group) {
  const refs = localFindings([{ ...run, groups: [group] }]).map(({ ref }) => ref);
  console.log(`\nGroup ${group.index}: ${group.files.length} files, ${group.findings.length} findings.`);
  group.findings.forEach(({ path, line, severity, summary }, position) =>
    console.log(`- ${refs[position]} ${severity} ${path}:${line} ${summary}`)
  );
}

async function reviewGroup(files, index, { code, args, isOnAddedLine }) {
  const prompt = reviewPrompt({ base: code.base, head: code.commit, files });
  const findings = parseReviewAnswer(await runSession(args, prompt));
  return {
    index,
    files,
    findings: findings.map((finding) => ({ ...finding, isOnAddedLine: isOnAddedLine(finding) })),
  };
}

const { values } = parseArgs({ options: { base: { type: 'string', default: 'origin/main' } } });
if (git('status', '--porcelain') !== '') {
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
const open = groups.filter(({ group }) => unreviewedFiles(readReviewLog(branch), code, group).length > 0);
console.log(
  `Reviewing ${files.length} files of ${code.commit} in ${open.length} of ${groups.length} groups.`
);

await Promise.all(
  open.map(async ({ group, index }) => {
    try {
      const reviewed = await reviewGroup(group, index, session);
      // Read again: another group can have finished since.
      writeReviewLog(branch, logWith(readReviewLog(branch), code, reviewed));
      printFindings(code, reviewed);
    } catch (error) {
      console.error(`\nGroup ${index} is not reviewed, run the command again for it: ${error.message}`);
      process.exitCode = 1;
    }
  })
);
