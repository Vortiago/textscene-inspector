import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

/** A session runs no hook of the settings: `reviewArguments` turns them off. */
const SETTINGS_WITH_NO_GRANT = ['hooks', 'includeCoAuthoredBy', 'gitAttribution'];

/** `tools` of an agent only takes tools away. `allowed-tools` and `permissionMode` give them. */
const HEADER_WITH_NO_GRANT = ['name', 'description', 'when_to_use', 'tools', 'model', 'color'];

/** What a skill, a command or an agent starts with, between two rules. */
const HEADER = /^---\s*\n([\s\S]*?)\n---/;

/** @typedef {{ path: string, text: string }} SessionFile */

/** Read by line: Claude Code loads a header that a YAML parser refuses, such as one with a bare `: `. */
function headerKeys(text) {
  const lines = HEADER.exec(text)?.[1].split('\n') ?? [];
  // An indented first line indents every key, so it counts as one that the list does not hold.
  return lines.filter((line, at) => at === 0 || /^[^\s#-]/.test(line)).map((line) => line.split(':')[0]);
}

/** @param {SessionFile} file */
function settingKeys({ path, text }) {
  try {
    return Object.keys(JSON.parse(text));
  } catch (error) {
    throw new Error(`read ${path}: ${error.message}`, { cause: error });
  }
}

/**
 * Throws on a key that could allow a review session more than its own arguments do.
 *
 * @param {SessionFile[]} files
 */
export function assertBranchGrantsNothing(files) {
  for (const file of files) {
    const isSettings = file.path.endsWith('.json');
    const accepted = isSettings ? SETTINGS_WITH_NO_GRANT : HEADER_WITH_NO_GRANT;
    const keys = isSettings ? settingKeys(file) : headerKeys(file.text);
    const grants = keys.filter((key) => !accepted.includes(key));
    if (grants.length > 0)
      throw new Error(`expected only ${accepted.join(', ')} in ${file.path}, found ${grants.join(', ')}`);
  }
}

/** The settings, skills, commands and agents that a session loads from the checked-out branch. */
export function readSessionFiles() {
  const paths = git('ls-files', '-z', '--', ':(glob)**/.claude/settings.json', ':(glob)**/.claude/**/*.md');
  return paths
    .split('\0')
    .filter(Boolean)
    .map((path) => ({ path, text: readFileSync(join(REPO_ROOT, path), 'utf8') }));
}
