import { localFindings, unreviewedFiles } from '../review-local/reviewLog.mjs';
import { section } from './section.mjs';
import { repeatedKinds, tableFaults } from './tableFaults.mjs';

/**
 * What the reviews leave open: the files no local review read, and the faults of the tables.
 *
 * @param {object} input
 * @param {import('./tableFaults.mjs').StateTables} input.tables
 * @param {import('./reviewFindings.mjs').Finding[]} input.githubFindings
 * @param {import('../review-local/reviewLog.mjs').ReviewRun[]} input.log
 * @param {{ code: Omit<import('../review-local/reviewLog.mjs').ReviewRun, 'groups'>, files: { path: string }[] }} input.reviewed
 * @param {import('./tableFaults.mjs').Facts} input.facts
 */
export function reviewRecord({ tables, githubFindings, log, reviewed: { code, files }, facts }) {
  const local = localFindings(log);
  const refsWithRow = new Set(tables.findings.rows.map(({ ref }) => ref));
  const paths = files.map(({ path }) => path);
  return {
    unreviewed: unreviewedFiles(log, code, paths),
    nitsWithNoRow: local.filter(
      ({ ref, tree, needsRow }) => tree === code.tree && !needsRow && !refsWithRow.has(ref)
    ),
    repeated: repeatedKinds(tables),
    faults: tableFaults({ tables, reviewFindings: [...githubFindings, ...local], facts }),
  };
}

const nitEntry = ({ ref, place, summary }) => `${ref} \`${place}\` ${summary}`;

const kindEntry = ({ kind, refs, check }) =>
  `${kind}: ${refs.length} findings, checked by ${check ?? 'nothing'}`;

/** @param {ReturnType<typeof reviewRecord>} record */
export function reviewRecordReport({ unreviewed, nitsWithNoRow, repeated, faults }) {
  return [
    section(
      'Changed files with no local review of the head',
      unreviewed.map((path) => `\`${path}\``)
    ),
    section('Nits of the local review with no row', nitsWithNoRow.map(nitEntry)),
    section('Kinds of fault found more than once', repeated.map(kindEntry)),
    section('Faults of the tables below', faults),
  ].join('\n');
}
