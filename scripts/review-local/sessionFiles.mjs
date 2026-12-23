import { git } from '../githooks/changes.mjs';

/** The folder can be a link, and a disk of Windows or macOS finds it in any case. */
const SESSION_FILES = [':(top,glob,icase)**/.claude', ':(top,glob,icase)**/.claude/**'];

/**
 * Throws when the branch changes a file that a review session loads, since each can allow or run a command.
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
