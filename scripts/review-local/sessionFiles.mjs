import { git } from '../githooks/changes.mjs';

/** What a session loads on its own. `.claude` can be a link to a folder. */
const LOADED = ['.claude', '.claude/**', 'AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md'];

/** In any folder and in any case, as a disk of Windows or macOS finds them. */
const SESSION_FILES = LOADED.map((path) => `:(top,glob,icase)**/${path}`);

/**
 * Throws when the branch changes a file that a review session loads on its own.
 *
 * @param {string} base - the commit whose files are trusted.
 */
export function assertSessionFilesUnchanged(base, run = git) {
  const changed = run('diff', '--name-only', '--no-renames', base, 'HEAD', '--', ...SESSION_FILES);
  if (changed === '') return;
  throw new Error(
    `The branch changes what a review session loads:\n${changed}\nIf you know these changes and trust them, run the command again with --trust-branch.`
  );
}
