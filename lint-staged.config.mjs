/**
 * The pre-commit hook's checks, over the staged files only: lint and format, so a commit takes
 * seconds. The pre-push hook runs the type checks and the nearby tests, and CI runs the full gate.
 */

const GOLDEN_HEADERS = 'node scripts/visual/goldenHeaders.mjs';
const CHAPTER = /[\\/]scripts[\\/]visual[\\/]scenes[\\/][^\\/]+\.mjs$/;
const FIXTURE = /[\\/]scenes[\\/]fixtures[\\/]/;

/** Once per run over every staged path that registers or holds a golden, so it never runs per file. */
const goldenHeaders = (pattern) => (files) =>
  files.some((file) => pattern.test(file)) ? GOLDEN_HEADERS : [];

/** @type {import('lint-staged').Configuration} */
export default {
  // One key, with the steps in an array, so they run in sequence: eslint fixes first, and Prettier
  // then formats the fixer's rewrite. lint-staged runs glob keys concurrently.
  '*.{ts,tsx,js,jsx,mjs}': [
    'eslint --cache --fix',
    'prettier --cache --write',
    // lint-staged hides the unstaged edits, so the working tree against HEAD is the commit.
    'node scripts/comments/check-comments.mjs --base HEAD',
    // After the writers: a chapter file Prettier is rewriting would not import.
    goldenHeaders(CHAPTER),
  ],
  // Disjoint from the key above, so running the two keys at once never writes one file twice.
  '*.{css,json,yaml,yml,html}': 'prettier --cache --write',
  '*.[tT]{[sS][cC][nN],[rR][eE][sS]}': ['node scripts/lintFixtures.mjs', goldenHeaders(FIXTURE)],
};
