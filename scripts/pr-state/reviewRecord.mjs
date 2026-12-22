import { localFindings, runsOf, unreviewedFiles } from '../review-local/reviewLog.mjs';
import { isRefOfBranch } from './prState.mjs';
import { section } from './section.mjs';
import { repeatedKinds, tableFaults } from './tableFaults.mjs';

/**
 * What the reviews leave open: the files no local review read, and the faults of the tables.
 *
 * @param {object} input
 * @param {import('./tableFaults.mjs').StateTables} input.tables
 * @param {import('./reviewFindings.mjs').Finding[]} input.githubFindings
 * @param {import('../review-local/reviewLog.mjs').ReviewRun[]} input.log
 * @param {ReturnType<typeof import('../review-local/reviewedCode.mjs').reviewedCode>} input.reviewed
 * @param {import('./tableFaults.mjs').Facts} input.facts
 */
export function reviewRecord({ tables, githubFindings, log, reviewed: { code, files }, facts }) {
  const refsWithRow = new Set(tables.findings.rows.map(({ ref }) => ref));
  const paths = files.map(({ path }) => path);
  return {
    unreviewed: unreviewedFiles(log, code, paths),
    nitsWithNoRow: localFindings(runsOf(log, code)).filter(
      ({ ref, needsRow }) => !needsRow && !refsWithRow.has(ref)
    ),
    repeated: repeatedKinds(tables),
    faults: tableFaults({ tables, githubFindings, log, facts }),
  };
}

const nitEntry = ({ ref, place, summary }) => `${ref} \`${place}\` ${summary}`;

const kindEntry = ({ kind, count, check }) => `${kind}: ${count} findings, checked by ${check ?? 'nothing'}`;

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

/**
 * What keeps a pull request from being ready in the reviews of its head, one sentence each.
 *
 * @param {Pick<ReturnType<typeof reviewRecord>, 'unreviewed' | 'faults'>} record
 * @param {Pick<import('./prState.mjs').BranchChange, 'head' | 'base' | 'pullRequest' | 'hasUncommittedChanges'>} change
 */
export function reviewGaps({ unreviewed, faults }, { head, base, pullRequest, hasUncommittedChanges }) {
  return [
    [
      pullRequest.headSha !== head.sha,
      `The head on GitHub is ${pullRequest.headSha}, and the tables were checked on ${head.sha}. Push or pull first.`,
    ],
    [
      !isRefOfBranch(base.ref, pullRequest.baseBranch),
      `The pull request goes into ${pullRequest.baseBranch}, and the reviews were checked against ${base.ref}: pass its branch as --base.`,
    ],
    [
      unreviewed.length > 0,
      'No local review read the whole head: run `pnpm review:local` with the same --base.',
    ],
    [faults.length > 0, 'The tables of the state file leave a finding or a case open: see their faults.'],
    [
      hasUncommittedChanges,
      'The tests the tables name ran on uncommitted changes, not on the head: commit or stash first, and keep the --out file outside the repository.',
    ],
  ]
    .filter(([isOpen]) => isOpen)
    .map(([, gap]) => gap);
}
