import { createHash } from 'node:crypto';

const LOCAL_REFERENCE = /^([0-9a-f]{8})-[0-9a-f]{8}-[0-9a-f]{8}$/;

/**
 * The code one local review reads, and the groups of files it has finished.
 *
 * @typedef {object} ReviewRun
 * @property {string} tree - git's hash of every file of the reviewed commit.
 * @property {string} base - the commit the diff starts from.
 * @property {string} commit
 * @property {{ index: number, files: string[], findings: LoggedFinding[] }[]} groups
 */

/**
 * @typedef {object} LoggedFinding
 * @property {string} path
 * @property {number | null} line - null for a finding on the whole file.
 * @property {'important' | 'nit' | 'pre_existing'} severity
 * @property {string} summary
 * @property {string} [scenario] - the input that shows the fault, with its result.
 * @property {boolean} isOnAddedLine
 */

/**
 * The run of `log` that read this exact code, or none. A new commit message starts no new run.
 *
 * @canonical The local review of one exact change
 * @param {ReviewRun[]} log
 * @param {Omit<ReviewRun, 'groups'>} code
 */
export const runsOf = (log, { tree, base }) => log.filter((run) => run.tree === tree && run.base === base);

/**
 * @param {ReviewRun[]} log
 * @param {Omit<ReviewRun, 'groups'>} code
 * @param {ReviewRun['groups'][number]} group - a group whose review completed.
 * @returns {ReviewRun[]}
 */
export function logWith(log, code, group) {
  const [run = { ...code, groups: [] }] = runsOf(log, code);
  const grown = { ...run, groups: [...run.groups, group] };
  return log.includes(run) ? log.with(log.indexOf(run), grown) : [...log, grown];
}

/**
 * The files of `files` no completed review of this exact code has read.
 *
 * @canonical The files a branch's local reviews have not read
 */
export function unreviewedFiles(log, code, files) {
  const read = new Set(runsOf(log, code).flatMap(({ groups }) => groups.flatMap((group) => group.files)));
  return files.filter((file) => !read.has(file));
}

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

/**
 * Every finding of the log. A review always finds more nits, so a nit needs no row.
 *
 * @canonical The findings of a branch's local reviews
 * @param {ReviewRun[]} log
 * @returns {(import('../pr-state/reviewFindings.mjs').Finding & { summary: string })[]}
 */
export function localFindings(log) {
  return log.flatMap((run) =>
    run.groups.flatMap(({ findings }) =>
      findings.map((finding) => ({
        ref: localReference(run, finding),
        author: 'the local review',
        place: finding.line ? `${finding.path}:${finding.line}` : finding.path,
        commit: run.commit,
        isOnAddedLine: finding.isOnAddedLine,
        needsRow: finding.severity !== 'nit',
        summary: finding.summary,
      }))
    )
  );
}
