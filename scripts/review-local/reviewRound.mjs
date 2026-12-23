import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { logPathOf, readJson, writeJson } from './reviewLogFile.mjs';

/** @typedef {import('./openFiles.mjs').ChangedFile & { from: string }} OpenFile */

/**
 * The prompts of one review by subagents, beside which each subagent saves its answer.
 *
 * @typedef {object} Round
 * @property {{ tree: string, base: string, commit: string }} code
 * @property {{ files: OpenFile[], prompt: string, answer: string }[]} groups - `prompt` and `answer` are paths.
 */

/** Beside the branch's log, which git ignores too. */
const roundPathOf = (branch) => logPathOf(branch).replace(/\.json$/, '.round');

const roundFileOf = (branch) => join(roundPathOf(branch), 'round.json');

export const removeRound = (branch) => rmSync(roundPathOf(branch), { recursive: true, force: true });

/**
 * Writes the prompt of each group in a file of its own, in place of an earlier round.
 *
 * @param {Round['code']} code
 * @param {OpenFile[][]} groups
 * @param {(files: OpenFile[], answer: string) => string} promptOf - the prompt whose subagent saves in `answer`.
 * @returns {Round}
 */
export function writeRound(branch, code, groups, promptOf) {
  removeRound(branch);
  mkdirSync(roundPathOf(branch), { recursive: true });
  // A subagent of an earlier round can still be at work, and must not answer for a group of this one.
  const id = randomUUID().slice(0, 8);
  const round = {
    code,
    groups: groups.map((files, index) => {
      const pathOf = (kind) => join(roundPathOf(branch), `${id}-${index + 1}.${kind}.md`);
      writeFileSync(pathOf('prompt'), promptOf(files, pathOf('answer')));
      return { files, prompt: pathOf('prompt'), answer: pathOf('answer') };
    }),
  };
  writeJson(roundFileOf(branch), round);
  return round;
}

/** @returns {Round} */
export function readRound(branch) {
  const round = readJson(roundFileOf(branch), 'a round');
  if (round) return round;
  throw new Error(
    `expected the prompts of a review in ${roundFileOf(branch)}: run \`pnpm review:local --prompts\` first`
  );
}

/**
 * Nothing, not an error, while the subagent of the group has not saved its answer: it may still be at work.
 *
 * @param {Round['groups'][number]} group
 */
export const readAnswer = ({ answer }) => (existsSync(answer) ? readFileSync(answer, 'utf8') : undefined);

/**
 * The saved answers of a round of `tree` whose group no log holds yet: a new round would remove them unread.
 *
 * @param {string} tree
 * @param {(group: Round['groups'][number]) => boolean} isLogged
 */
export function waitingAnswers(branch, tree, isLogged) {
  if (!existsSync(roundFileOf(branch))) return [];
  const round = readRound(branch);
  if (round.code.tree !== tree) return [];
  return round.groups
    .filter((group) => !isLogged(group) && readAnswer(group) !== undefined)
    .map(({ answer }) => answer);
}

/**
 * The Write tool refuses to replace a file that its session has not read, so a new subagent needs none there.
 *
 * @param {Round['groups'][number]} group
 */
export const removeAnswer = ({ answer }) => rmSync(answer, { force: true });
