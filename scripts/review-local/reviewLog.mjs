import { createHash } from 'node:crypto';

const LOCAL_REFERENCE = /^([0-9a-f]{8})-[0-9a-f]{8}-[0-9a-f]{8}$/;

/**
 * One finished session of a local review, and the findings it reported.
 *
 * @typedef {object} Review
 * @property {string} base - the commit that the branch starts from.
 * @property {string} commit
 * @property {ReadFile[]} files
 * @property {LoggedFinding[]} findings
 */

/**
 * @typedef {object} ReadFile
 * @property {string} path
 * @property {string} edit - git's hashes of the file's content where its diff starts and at `commit`.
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

/** @typedef {Omit<LoggedFinding, 'isOnChangedLine'>} ReportedFinding */

/**
 * The review of a group of files, by the findings that its session reported.
 *
 * @param {ReadFile[]} files
 * @param {ReportedFinding[]} findings
 * @param {{ code: { base: string, commit: string }, isOnChangedLine: (finding: { path: string, line: number | null }) => boolean }} session
 * @returns {Review}
 */
export const reviewOf = (files, findings, { code: { base, commit }, isOnChangedLine }) => ({
  base,
  commit,
  files: files.map(({ path, edit }) => ({ path, edit })),
  findings: findings.map((finding) => ({ ...finding, isOnChangedLine: isOnChangedLine(finding) })),
});

/** The content of a file before and after an edit, by git's hashes. */
const contentsOf = ({ edit }) => edit.split('..');

/**
 * The reviews that lead from the content before the change of a file, each from what an earlier one read.
 *
 * @param {Review[]} log
 * @param {ReadFile} file
 */
export function reviewsOf(log, { path, edit }) {
  const [before] = contentsOf({ edit });
  const read = new Set([before]);
  return log.filter((review) => {
    const [from, to] = review.files.filter((file) => file.path === path).flatMap(contentsOf);
    return read.has(from) && read.add(to);
  });
}

const isReadBy = (review, { path, edit }) =>
  review.files.some((file) => file.path === path && contentsOf(file)[1] === contentsOf({ edit })[1]);

/**
 * The files of `files` whose present content no chain of finished reviews reaches.
 *
 * @canonical The files a branch's local reviews have not read
 * @template {ReadFile} File
 * @param {Review[]} log
 * @param {File[]} files
 */
export const unreviewedFiles = (log, files) =>
  files.filter((file) => !reviewsOf(log, file).some((review) => isReadBy(review, file)));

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
    isNit: finding.severity === 'nit',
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
