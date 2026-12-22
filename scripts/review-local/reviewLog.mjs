const LOCAL_REFERENCE = /^(([0-9a-f]{8})-[0-9a-f]{8})-\d+\.\d+$/;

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

/** Two commands at the same time can review one group, and a reference names one finding. */
const freeIndex = (groups, wanted) =>
  groups.some(({ index }) => index === wanted) ? Math.max(...groups.map(({ index }) => index)) + 1 : wanted;

/**
 * @param {ReviewRun[]} log
 * @param {Omit<ReviewRun, 'groups'>} code
 * @param {ReviewRun['groups'][number]} group - a group whose review completed. It takes a free index.
 * @returns {ReviewRun[]}
 */
export function logWith(log, code, group) {
  const [run = { ...code, groups: [] }] = runsOf(log, code);
  const grown = { ...run, groups: [...run.groups, { ...group, index: freeIndex(run.groups, group.index) }] };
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

const runName = ({ commit, base }) => `${commit.slice(0, 8)}-${base.slice(0, 8)}`;

/** What the tables of a state file call a finding of a local review: see `LOCAL_REFERENCE`. */
const localReference = (run, index, position) => `${runName(run)}-${index}.${position + 1}`;

/**
 * What a local reference says of its finding, for a row whose log went with its container.
 *
 * @canonical The finding behind a local reference with no log
 * @param {ReviewRun[]} log
 * @returns {import('../pr-state/reviewFindings.mjs').Finding | undefined}
 */
export function lostFindingOf(log, ref) {
  const [, name, commit] = LOCAL_REFERENCE.exec(ref) ?? [];
  return name && !log.some((run) => runName(run) === name) ? { ref, commit } : undefined;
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
    run.groups.flatMap(({ index, findings }) =>
      findings.map(({ path, line, severity, summary, isOnAddedLine }, position) => ({
        ref: localReference(run, index, position),
        author: 'the local review',
        place: line ? `${path}:${line}` : path,
        commit: run.commit,
        isOnAddedLine,
        needsRow: severity !== 'nit',
        summary,
      }))
    )
  );
}
