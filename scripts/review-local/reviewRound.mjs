import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { logPathOf } from './reviewLogFile.mjs';

/** @typedef {import('./openFiles.mjs').ChangedFile & { from: string }} OpenFile */

/**
 * The prompts of one review by subagents, and the answers that the thread saves beside them.
 *
 * @typedef {object} Round
 * @property {{ tree: string, base: string, commit: string }} code
 * @property {{ files: OpenFile[], prompt: string, answer: string }[]} groups - `prompt` and `answer` are paths.
 */

/** The folder of a branch's round, beside its log, which git ignores too. */
export const roundPathOf = (branch) => logPathOf(branch).replace(/\.json$/, '.round');

const roundFileOf = (branch) => join(roundPathOf(branch), 'round.json');

export const removeRound = (branch) => rmSync(roundPathOf(branch), { recursive: true, force: true });

/** @param {Round} round */
export function saveRound(branch, round) {
  writeFileSync(roundFileOf(branch), `${JSON.stringify(round, null, 2)}\n`);
}

/**
 * Writes the prompt of each group in a file of its own, in place of an earlier round.
 *
 * @param {Round['code']} code
 * @param {{ files: OpenFile[], prompt: string }[]} groups - `prompt` is the text of the prompt.
 * @returns {Round}
 */
export function writeRound(branch, code, groups) {
  removeRound(branch);
  mkdirSync(roundPathOf(branch), { recursive: true });
  const round = {
    code,
    groups: groups.map(({ files, prompt }, index) => {
      const pathOf = (kind) => join(roundPathOf(branch), `${index + 1}.${kind}.md`);
      writeFileSync(pathOf('prompt'), prompt);
      return { files, prompt: pathOf('prompt'), answer: pathOf('answer') };
    }),
  };
  saveRound(branch, round);
  return round;
}

/** @returns {Round} */
export function readRound(branch) {
  const path = roundFileOf(branch);
  if (!existsSync(path)) {
    throw new Error(`expected the prompts of a review in ${path}: run \`pnpm review:local --prompts\` first`);
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`expected the JSON of a round in ${path}: ${error.message}`, { cause: error });
  }
}

/** @param {Round['groups'][number]} group */
export function readAnswer({ prompt, answer }) {
  if (!existsSync(answer)) {
    throw new Error(`save the last message of the subagent of ${prompt} in ${answer}`);
  }
  return readFileSync(answer, 'utf8');
}
