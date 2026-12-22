import { posix } from 'node:path';

/** Four reviews of 3,153 lines found 12 of 41 known faults, and one review of them all found 5. */
const LINES_PER_REVIEW = 800;

/** Each review starts agents of its own, so a very large change gets larger groups. */
const MAX_REVIEWS = 6;

/** What REVIEW.md tells a review to skip by name: files that another repository or a tool writes. */
export const NOT_REVIEWED = [
  'pnpm-lock.yaml',
  'scripts/vendor-godot-demos/text-resources/',
  '.claude/rules/',
  '.claude/skills/conventional-commits/',
  '.claude/agents/ste-review.md',
];

/** The name of a file that a script of this repository writes. A JSON file has no line for a stamp. */
const GENERATED = /\.generated\.\w+$/;

export const isReviewed = (path) =>
  !GENERATED.test(path) &&
  !NOT_REVIEWED.some((skipped) => (skipped.endsWith('/') ? path.startsWith(skipped) : path === skipped));

/**
 * The changed text files of a diff, each with how many lines it adds and removes.
 *
 * @param {string} numstat - `git diff --numstat --no-renames` output. Git gives a binary file no count.
 */
export function parseNumstat(numstat) {
  return numstat
    .split('\n')
    .map((line) => line.split('\t'))
    .filter(([added, , path]) => path !== undefined && added !== '-')
    .map(([added, removed, path]) => ({ path, lines: Number(added) + Number(removed) }));
}

const linesOf = (files) => files.reduce((sum, { lines }) => sum + lines, 0);

/** The path with no extension, so `a/b.ts` and `a/b.test.ts` share one review. */
const stemOf = (path) => posix.join(posix.dirname(path), posix.basename(path).split('.')[0]);

/** The paths of each review: about the same number of lines each, in the order of their paths. */
export function groupFiles(files) {
  const total = linesOf(files);
  const reviews = Math.min(MAX_REVIEWS, Math.max(1, Math.ceil(total / LINES_PER_REVIEW)));
  const sorted = files.toSorted((a, b) => (a.path < b.path ? -1 : 1));
  const groups = new Map();
  let linesBefore = 0;
  for (const unit of Map.groupBy(sorted, ({ path }) => stemOf(path)).values()) {
    const lines = linesOf(unit);
    const middle = linesBefore + lines / 2;
    const review = Math.min(reviews - 1, Math.floor((middle * reviews) / (total || 1)));
    groups.set(review, [...(groups.get(review) ?? []), ...unit.map(({ path }) => path)]);
    linesBefore += lines;
  }
  return [...groups.values()];
}
