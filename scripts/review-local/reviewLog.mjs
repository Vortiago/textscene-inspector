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
 * @property {number} line
 * @property {'important' | 'nit' | 'pre_existing'} severity
 * @property {string} summary
 * @property {boolean} isOnAddedLine
 */

const readsCodeOf =
  ({ tree, base }) =>
  (run) =>
    run.tree === tree && run.base === base;

/**
 * @param {ReviewRun[]} log
 * @param {Omit<ReviewRun, 'groups'>} code
 * @param {ReviewRun['groups'][number]} group - a group whose review completed.
 * @returns {ReviewRun[]}
 */
export function logWith(log, code, group) {
  const run = log.find(readsCodeOf(code)) ?? { ...code, groups: [] };
  const grown = { ...run, groups: [...run.groups, group] };
  return log.includes(run) ? log.with(log.indexOf(run), grown) : [...log, grown];
}

/**
 * The files of `files` no completed review of this exact code has read.
 *
 * @canonical The files a branch's local reviews have not read
 */
export function unreviewedFiles(log, code, files) {
  const read = new Set(log.find(readsCodeOf(code))?.groups.flatMap((group) => group.files));
  return files.filter((file) => !read.has(file));
}

/** `<commit>-<group>.<number>`, what the tables of a state file call a finding of a local review. */
export const localReference = (commit, index, position) => `${commit.slice(0, 8)}-${index}.${position + 1}`;

const LOCAL_REFERENCE = /^([0-9a-f]{8})-\d+\.\d+$/;

/**
 * The finding a local reference names, for a row whose log went with its container.
 *
 * @canonical The commit behind a local reference
 * @returns {import('../pr-state/reviewFindings.mjs').Finding | undefined}
 */
export function localFindingOf(ref) {
  const commit = LOCAL_REFERENCE.exec(ref)?.[1];
  return commit && { ref, commit, isOnAddedLine: true };
}

/**
 * Every finding of the log. A review always finds more nits, so a nit needs no row.
 *
 * @canonical The findings of a branch's local reviews
 * @param {ReviewRun[]} log
 * @returns {(import('../pr-state/reviewFindings.mjs').Finding & { tree: string, summary: string })[]}
 */
export function localFindings(log) {
  return log.flatMap(({ commit, tree, groups }) =>
    groups.flatMap(({ index, findings }) =>
      findings.map(({ path, line, severity, summary, isOnAddedLine }, position) => ({
        ref: localReference(commit, index, position),
        author: 'the local review',
        place: `${path}:${line}`,
        commit,
        tree,
        isOnAddedLine,
        needsRow: severity !== 'nit',
        summary,
      }))
    )
  );
}
