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

/** The content of a file before and after an edit, by git's hashes. */
const contentsOf = ({ edit }) => edit.split('..');

/** The reviews that lead from the content before the change, each from what an earlier one read. */
function chainOf(log, { path, edit }) {
  const [before] = contentsOf({ edit });
  const read = new Set([before]);
  return log.flatMap((review) => {
    const [from, to] = review.files.filter((file) => file.path === path).flatMap(contentsOf);
    if (!read.has(from)) return [];
    read.add(to);
    return [{ review, content: to }];
  });
}

/**
 * The last review of a file, which the review of the next fix starts from.
 *
 * @param {Review[]} log
 * @param {ReadFile} file
 * @returns {Review | undefined}
 */
export const lastReviewOf = (log, file) => chainOf(log, file).at(-1)?.review;

/**
 * The files of `files` whose present content no chain of finished reviews reaches.
 *
 * @canonical The files a branch's local reviews have not read
 * @template {ReadFile} File
 * @param {Review[]} log
 * @param {File[]} files
 */
export const unreviewedFiles = (log, files) =>
  files.filter((file) => !chainOf(log, file).some(({ content }) => content === contentsOf(file)[1]));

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
 * The findings of the reviews that read the present text of `files`.
 *
 * @canonical The local review findings on the present text of a change
 * @param {Review[]} log
 * @param {ReadFile[]} files
 */
export function presentFindings(log, files) {
  const presentContents = new Map(files.map((file) => [file.path, contentsOf(file)[1]]));
  const isPresent = (review, { path }) =>
    review.files.some((read) => read.path === path && contentsOf(read)[1] === presentContents.get(path));
  return log.flatMap((review) =>
    findingsOf({ ...review, findings: review.findings.filter((finding) => isPresent(review, finding)) })
  );
}
