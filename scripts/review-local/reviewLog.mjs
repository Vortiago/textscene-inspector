import { createHash } from 'node:crypto';

const LOCAL_REFERENCE = /^([0-9a-f]{8})-[0-9a-f]{8}-[0-9a-f]{8}$/;

/**
 * One finished session of a local review, and the findings it reported.
 *
 * @typedef {object} Review
 * @property {string} base - the commit the diff starts from.
 * @property {string} commit
 * @property {ReadFile[]} files
 * @property {LoggedFinding[]} findings
 */

/**
 * @typedef {object} ReadFile
 * @property {string} path
 * @property {string} edit - git's hashes of the file's content before and after the change.
 */

/**
 * @typedef {object} LoggedFinding
 * @property {string} path
 * @property {number | null} line - null for a finding on the whole file.
 * @property {'important' | 'nit' | 'pre_existing'} severity
 * @property {string} summary
 * @property {string} [scenario] - the input that shows the fault, with its result.
 * @property {boolean} isOnChangedLine
 */

/** A fix of one file, or a merge that leaves a file alone, keeps the reviews of every other edit. */
const hasRead = ({ files }, { path, edit }) => files.some((read) => read.path === path && read.edit === edit);

/**
 * The files of `files` whose exact edit no finished review has read.
 *
 * @canonical The files a branch's local reviews have not read
 * @template {ReadFile} File
 * @param {Review[]} log
 * @param {File[]} files
 */
export const unreviewedFiles = (log, files) =>
  files.filter((file) => !log.some((review) => hasRead(review, file)));

/** Not the place in the log: after a lost log that place names another finding, and an old row answers it. */
const contentHash = ({ path, line, summary }) =>
  createHash('sha256')
    .update(JSON.stringify([path, line, summary]))
    .digest('hex');

/** What the tables of a state file call a finding of a local review: see `LOCAL_REFERENCE`. */
const localReference = ({ commit, base }, finding) =>
  [commit, base, contentHash(finding)].map((hash) => hash.slice(0, 8)).join('-');

/**
 * What a local reference says of its finding, for a row whose log went with its container.
 *
 * @canonical The finding behind a local reference with no log
 * @returns {import('../pr-state/reviewFindings.mjs').Finding | undefined}
 */
export function lostFindingOf(ref) {
  const commit = LOCAL_REFERENCE.exec(ref)?.[1];
  return commit && { ref, commit };
}

/** @typedef {import('../pr-state/reviewFindings.mjs').Finding & { summary: string }} LocalFinding */

/**
 * The findings of one review. A review always finds more nits, so a nit needs no row.
 *
 * @param {Pick<Review, 'base' | 'commit' | 'findings'>} review
 * @returns {LocalFinding[]}
 */
const findingsOf = (review) =>
  review.findings.map((finding) => ({
    ref: localReference(review, finding),
    author: 'the local review',
    place: finding.line ? `${finding.path}:${finding.line}` : finding.path,
    commit: review.commit,
    isOnChangedLine: finding.isOnChangedLine,
    isPreExisting: finding.severity === 'pre_existing',
    needsRow: finding.severity !== 'nit',
    severity: finding.severity,
    summary: finding.summary,
    scenario: finding.scenario,
  }));

/**
 * Every finding of the log, also those of a file that has changed since.
 *
 * @canonical The findings of a branch's local reviews
 * @param {Review[]} log
 */
export const localFindings = (log) => log.flatMap(findingsOf);

/**
 * The findings in the present text of `files`.
 *
 * @canonical The local review findings on the present text of a change
 * @param {Review[]} log
 * @param {ReadFile[]} files
 */
export function presentFindings(log, files) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const isPresent = (review, { path }) => byPath.has(path) && hasRead(review, byPath.get(path));
  return log.flatMap((review) =>
    findingsOf({ ...review, findings: review.findings.filter((finding) => isPresent(review, finding)) })
  );
}
