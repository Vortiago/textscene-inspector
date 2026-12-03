#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The first line of the comment, which the workflow searches for to update it in place. */
const BUNDLE_SIZE_COMMENT_MARKER = '<!-- bundle-size -->';

export const TITLES = {
  webview: 'VS Code webview script',
  webPublicFirstPaint: 'Web previewer first paint, public edition',
};

// Twelve hex digits name a commit in this repository without a clash, and fit a table cell.
const SHORT_SHA_LENGTH = 12;

const short = (sha) => sha.slice(0, SHORT_SHA_LENGTH);
const bytes = (n) => n.toLocaleString('en-US');
const signed = (n) => (n > 0 ? `+${bytes(n)}` : bytes(n));

/** @typedef {{ sizes: Record<string, number>, budgets: Record<string, number> }} Measure */

/**
 * @param {Measure & { sha: string }} head the pull request's measure (measures.mjs) and its head commit
 * @param {(Measure & { sha: string }) | null} base the base branch's last measure, or null when none exists
 * @param {string} baseRef the base branch
 * @returns {string} the comment body
 */
export function bundleSizeComment(head, base, baseRef) {
  // Known names only: a name becomes comment text.
  const measured = Object.keys(TITLES).filter((name) => isMeasured(head, name));
  const grows = base !== null && measured.some((name) => head.sizes[name] > (base.sizes[name] ?? Infinity));
  const raised =
    base !== null && measured.some((name) => head.budgets[name] > (base.budgets[name] ?? Infinity));
  return [
    BUNDLE_SIZE_COMMENT_MARKER,
    '## Bundle size',
    '',
    base
      ? `Gzipped bytes of ${short(head.sha)} against \`${baseRef}\` at ${short(base.sha)}.`
      : `No measure of \`${baseRef}\` at or before the base commit was found, so the change of ${short(head.sha)} is unknown.`,
    '',
    '| Bundle | Base | This pull request | Change | Budget | Headroom |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...Object.keys(TITLES).map((name) =>
      measured.includes(name) ? row(name, head, base) : unmeasuredRow(name, base)
    ),
    ...(grows
      ? ['', 'A pull request that adds bytes says in its description what it tried to remove them.']
      : []),
    ...(raised
      ? ['', 'This pull request raises a size budget. Only the repository owner raises a budget (ADR-0090).']
      : []),
    '',
  ].join('\n');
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
    ...Array(4).fill('not measured'),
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
function main([headPath, headSha, basePath, baseSha, baseRef, out]) {
  const head = { ...JSON.parse(readFileSync(headPath, 'utf8')), sha: headSha };
  const base =
    baseSha && existsSync(basePath) ? { ...JSON.parse(readFileSync(basePath, 'utf8')), sha: baseSha } : null;
  writeFileSync(out, bundleSizeComment(head, base, baseRef));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
