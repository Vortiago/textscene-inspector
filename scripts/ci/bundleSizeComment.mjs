#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The first line of the comment, which the workflow searches for to update it in place. */
const BUNDLE_SIZE_COMMENT_MARKER = '<!-- bundle-size -->';

export const TITLES = {
  webview: 'VS Code webview script',
  webPublicFirstPaint: 'Web previewer first paint, public edition',
};

const COLUMNS = ['Bundle', 'Base', 'This pull request', 'Change', 'Budget', 'Headroom'];

// Against an older base the change also holds the base's own growth, so the note asks only.
const GROWTH_NOTE = 'A pull request that adds bytes says in its description what it tried to remove them.';

// Twelve hex digits name a commit in this repository without a clash, and fit a table cell.
const SHORT_SHA_LENGTH = 12;

const short = (sha) => sha.slice(0, SHORT_SHA_LENGTH);
const bytes = (n) => n.toLocaleString('en-US');
const signed = (n) => (n > 0 ? `+${bytes(n)}` : bytes(n));

/** @typedef {{ sizes: Record<string, number>, budgets: Record<string, number> }} Measure */

/**
 * @param {Measure & { sha: string }} head the measure (measures.mjs) of the head merged into the base
 * @param {(Measure & { sha: string }) | null} base the newest measure at or before the base commit, or null
 * @param {{ ref: string, sha: string }} baseCommit the base branch and the commit the head merged into
 * @returns {string} the comment body
 */
export function bundleSizeComment(head, base, baseCommit) {
  // Known names only: a name becomes comment text.
  const measuredNames = Object.keys(TITLES).filter((name) => isMeasured(head, name));
  const grows =
    base !== null && measuredNames.some((name) => head.sizes[name] > (base.sizes[name] ?? Infinity));
  const raised =
    base !== null && measuredNames.some((name) => head.budgets[name] > (base.budgets[name] ?? Infinity));
  const isBaseOlder = base !== null && base.sha !== baseCommit.sha;
  return [
    BUNDLE_SIZE_COMMENT_MARKER,
    '## Bundle size',
    '',
    intro(head, base, baseCommit),
    '',
    `| ${COLUMNS.join(' | ')} |`,
    `| --- |${' ---: |'.repeat(COLUMNS.length - 1)}`,
    ...Object.keys(TITLES).map((name) =>
      measuredNames.includes(name) ? row(name, head, base) : unmeasuredRow(name, base)
    ),
    ...(grows ? ['', GROWTH_NOTE] : []),
    ...(raised ? ['', raisedNote(isBaseOlder)] : []),
    '',
  ].join('\n');
}

function intro(head, base, { ref, sha }) {
  const merged = `Gzipped bytes of ${short(head.sha)} merged into \`${ref}\` at ${short(sha)}`;
  if (base === null) return `${merged}. No measure of \`${ref}\` at or before that commit was found.`;
  if (base.sha === sha) return `${merged}, against that commit.`;
  return (
    `${merged}, against the older ${short(base.sha)}, the newest measured commit before it. ` +
    `The change also holds what \`${ref}\` added after ${short(base.sha)}.`
  );
}

/** Against an older base, a higher budget can be the base branch's own raise. */
function raisedNote(isBaseOlder) {
  return isBaseOlder
    ? 'A size budget is higher than at the older base commit. ' +
        'The diff of `budgets.mjs` shows whether this pull request raises it (ADR-0090).'
    : 'This pull request raises a size budget. Only the repository owner raises a budget (ADR-0090).';
}

/** A fork's run writes the measures, so only whole numbers count as measured. */
function isMeasured(head, name) {
  return Number.isInteger(head?.sizes?.[name]) && Number.isInteger(head?.budgets?.[name]);
}

/** A build that stopped before a bundle has no measure of it, which the table says, not hides. */
function unmeasuredRow(name, base) {
  const baseSize = base?.sizes[name];
  const cells = [
    TITLES[name],
    baseSize === undefined ? 'none' : bytes(baseSize),
    ...Array(COLUMNS.length - 2).fill('not measured'),
  ];
  return `| ${cells.join(' | ')} |`;
}

function row(name, head, base) {
  const size = head.sizes[name];
  const budget = head.budgets[name];
  const baseSize = base?.sizes[name];
  const baseBudget = base?.budgets[name];
  const headroom = budget - size;
  const cells = [
    TITLES[name],
    baseSize === undefined ? 'none' : bytes(baseSize),
    bytes(size),
    baseSize === undefined ? 'unknown' : signed(size - baseSize),
    baseBudget === undefined || baseBudget === budget
      ? bytes(budget)
      : `${bytes(budget)} (was ${bytes(baseBudget)})`,
    headroom < 0 ? `${bytes(-headroom)} over` : bytes(headroom),
  ];
  return `| ${cells.join(' | ')} |`;
}

/** Reads the head and base measures CI wrote, and writes the comment to `out`. */
function main([headPath, headSha, basePath, measuredBaseSha, baseSha, baseRef, out]) {
  // A build that stopped before it measured writes no sizes, and the table then says so.
  const head = { ...readMeasure(headPath), sha: headSha };
  const base =
    measuredBaseSha && existsSync(basePath) ? { ...readMeasure(basePath), sha: measuredBaseSha } : null;
  writeFileSync(out, bundleSizeComment(head, base, { ref: baseRef, sha: baseSha }));
}

function readMeasure(path) {
  if (!existsSync(path)) return { sizes: {}, budgets: {} };
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`read measure ${path}: ${e.message}`, { cause: e });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
