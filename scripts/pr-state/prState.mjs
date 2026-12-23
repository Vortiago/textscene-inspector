import { addedLines } from '../gitDiff.mjs';
import { changedEntries } from '../gitNameStatus.mjs';
import { isScopeCutDocument, unownedScopeCuts } from '../scope-cuts/scopeCuts.mjs';
import { goldenNameOf } from '../visual/baselinePath.mjs';
import { section } from './section.mjs';

/** A line that puts work off or switches a test off: a reviewer asks for the reason of each. */
const DEFERS_WORK = /\b(TODO|FIXME|HACK)\b|\b(it|test|describe)\.(skip|todo|only)\b/;

/** The start of a comment in the languages of the repository, with the text that follows it. */
const COMMENT = /(?:\/\/|\/\*|^\s*\*|#\s|<!--)(.*)/;

const commentOf = (text) => COMMENT.exec(text)?.[1] ?? '';

/** A word that names a fallback. Only a comment counts: core uses the word in over 500 lines of code. */
const FALLBACK = /\bfallback\b/i;

/** A line that records a gap of a feature, in the words the comparison sheets use. */
const RECORDS_LIMIT = /known limitation|approximated|not supported|unsupported/i;

/** The words that record a gap only in a document. Code and its comments use them for other things. */
const RECORDS_LIMIT_IN_DOCUMENT = /\bfallback\b|\bstays in\b/i;

function recordsLimit({ path, text }) {
  return RECORDS_LIMIT.test(text) || (path.endsWith('.md') && RECORDS_LIMIT_IN_DOCUMENT.test(text));
}

function isFlagged(line) {
  return DEFERS_WORK.test(line.text) || FALLBACK.test(commentOf(line.text)) || recordsLimit(line);
}

/**
 * A limit line, as REVIEW.md has it: a line of a document or a comment that records a limit. It
 * needs an owner in the pull request body. Code that holds the same words needs none.
 */
function isLimitLine({ path, text }) {
  return path.endsWith('.md') ? recordsLimit({ path, text }) : RECORDS_LIMIT.test(commentOf(text));
}

/** The owner of a limit line: an issue number, the link of an issue, or the words "no issue" beside the reason. */
const NAMES_LIMIT_OWNER = /#\d+|\/issues\/\d+|\bno issue\b/i;

/** The directory and the name of a file, which is how a body names a sheet: `textedit/comparison.md`. */
const shortPathOf = (path) => path.split('/').slice(-2).join('/');

/** A run of path characters. A sentence can end on one, so `namedPaths` drops the full stops after it. */
const PATH_LIKE = /[\w./-]+/g;

const namedPaths = (bodyLine) => (bodyLine.match(PATH_LIKE) ?? []).map((name) => name.replace(/\.+$/, ''));

const endsOnSegments = (path, tail) => path === tail || path.endsWith(`/${tail}`);

/**
 * Whole segments, not a substring: `label/comparison.md` is the end of `richtextlabel/comparison.md`
 * too, so a substring gives the owner of one sheet to the other.
 */
function namesFile(bodyLine, path) {
  const shortPath = shortPathOf(path);
  return namedPaths(bodyLine).some((name) => endsOnSegments(path, name) && endsOnSegments(name, shortPath));
}

/** The results a check ends on with nothing for its pull request to fix. */
const PASSED_RESULTS = new Set(['success', 'skipped', 'neutral']);

/** The files that hold a table of exemptions from a gate, each with what its table exempts. */
export const EXEMPTION_TABLES = new Map([
  ['packages/textscene-core/src/linter/fixtureLint.test.ts', 'the advisories a unit fixture may report'],
  ['scripts/testOnlyExports.core.mjs', 'the exports kept although only tests import them'],
  ['scripts/ci/visualScope.mjs', 'the files a change may touch with no visual run'],
  ['scripts/ci/docScope.mjs', 'the files a change may touch with no build and no browser test'],
  ['eslint.config.js', 'the lint rules and the files they skip'],
  ['scripts/vendor-prune.mjs', 'the importers whose sidecars the previewer reads'],
  ['scripts/import-sidecar-allowlist.test.mjs', 'the import parameters a vendored sidecar may set'],
  ['scripts/resourceLookups.test.mjs', 'the readers not moved onto resources/reading yet'],
  ['scripts/scope-cuts/knownUnownedCuts.mjs', 'the scope cuts of a document that name no owner'],
]);

/**
 * @typedef {object} BranchChange
 * @property {{ sha: string, branch: string }} head
 * @property {{ ref: string, sha: string }} base - the ref the branch left, and the commit where it left.
 * @property {string} nameStatus - `git diff --name-status --no-renames <base.sha> <head.sha>` output.
 * @property {string} diff - `git diff -U0 <base.sha> <head.sha>` output, uncoloured, with the `a/` and `b/` prefixes.
 * @property {Document[]} documents - each Markdown file the change adds or edits.
 * @property {boolean} [hasUncommittedChanges] - whether the working tree differs from the head.
 * @property {string[]} unkeptTestOnlyExports - each `file#name` only tests import, the kept ones left out.
 * @property {PullRequest} [pullRequest]
 */

/**
 * @typedef {object} Document
 * @property {string} path
 * @property {string} text - the whole file at the head: a cut takes its meaning from the list it stands in.
 */

/**
 * @typedef {object} PullRequest
 * @property {number} number
 * @property {boolean} draft
 * @property {string} mergeableState
 * @property {string} headSha
 * @property {string} baseBranch
 * @property {string} body
 * @property {number} reviewCommentCount - the comments on lines of the diff, replies included.
 * @property {{workflow_id: number, name: string, head_branch: string, html_url: string}[] | null} startupFailures
 * @property {Check[]} checks - the latest run of each check on `headSha`.
 * @property {{ number: number, body: string }[]} closedIssues - each issue the body closes.
 * @property {CodexReview | null} codexReview - the latest Codex review of the pull request, on any commit.
 * @property {import('./reviewFindings.mjs').Finding[]} findings - what its reviewers found on lines of the diff.
 */

/**
 * @typedef {object} CodexReview
 * @property {string} commitSha - the commit Codex reviewed.
 * @property {string} status - `completed`, or `failed` for a review that stopped, such as at a usage limit.
 */

/**
 * @typedef {object} Check
 * @property {string} name
 * @property {string} result - GitHub's conclusion, or its status for a check with no conclusion yet.
 */

/** The states, the head, the base and the body of a pull request, from GitHub's JSON for it. */
export function parsePullRequest(json) {
  const pullRequest = JSON.parse(json);
  return {
    number: pullRequest.number,
    draft: pullRequest.draft,
    mergeableState: pullRequest.mergeable_state,
    headSha: pullRequest.head.sha,
    baseBranch: pullRequest.base.ref,
    // GitHub gives null, not an empty string, for a pull request with no body.
    body: pullRequest.body ?? '',
    reviewCommentCount: pullRequest.review_comments,
  };
}

export function parseStartupFailures(text) {
  return JSON.parse(text)
    .flatMap((page) => page.workflow_runs)
    .filter((run) => run.conclusion === 'startup_failure');
}

/**
 * A commit holds a run of a job for each event that started its workflow, so a name repeats.
 *
 * @returns {Check[]}
 */
export function parseCheckRuns(tsv) {
  const latestRunOf = new Map();
  for (const line of tsv.split('\n')) {
    if (line === '') continue;
    const [name, result, startedAt] = line.split('\t');
    const run = { result, startedAt };
    if (!latestRunOf.has(name) || replaces(run, latestRunOf.get(name))) latestRunOf.set(name, run);
  }
  return [...latestRunOf].map(([name, { result }]) => ({ name, result }));
}

/** An event that skips a job, such as a label the Claude review ignores, hides no run that did work. */
function replaces(run, kept) {
  if ((run.result === 'skipped') !== (kept.result === 'skipped')) return kept.result === 'skipped';
  // ISO 8601 times in UTC sort as text.
  return run.startedAt >= kept.startedAt;
}

/** The name of the job in `.github/workflows/claude-review.yml`, which GitHub gives its check. */
export const CLAUDE_REVIEW_CHECK = 'Review';

/** The result of the Claude review on the head, or null for one that never ran there. */
function claudeReviewOf({ checks }) {
  const result = checks.find(({ name }) => name === CLAUDE_REVIEW_CHECK)?.result;
  return result === undefined || result === 'skipped' ? null : result;
}

export const CODEX_LOGIN = 'chatgpt-codex-connector[bot]';

/** The state Codex keeps in its summary comment, which it edits for each review. */
const CODEX_REVIEW_STATE = /<!-- codex-review-state:v1 (\{.*\}) -->/;

/**
 * @param {string} text - the comments of the pull request, as `gh api --paginate --slurp` gives them.
 * @returns {CodexReview | null}
 */
export function parseCodexReview(text) {
  const state = JSON.parse(text)
    .flat()
    .filter(({ user }) => user?.login === CODEX_LOGIN)
    .map(({ body }) => CODEX_REVIEW_STATE.exec(body))
    .findLast(Boolean);
  const review = state && JSON.parse(state[1]).code_review;
  return review?.commit_sha ? { commitSha: review.commit_sha, status: review.status } : null;
}

const isCodexReviewOnHead = ({ codexReview, headSha }) => codexReview?.commitSha === headSha;

/**
 * Whether a Claude or a Codex review passed on the head. A pull request with neither is not ready.
 *
 * @param {Pick<PullRequest, 'headSha' | 'checks' | 'codexReview'>} pullRequest
 */
export function hasPassedReview(pullRequest) {
  const hasCodexPassed = isCodexReviewOnHead(pullRequest) && pullRequest.codexReview.status === 'completed';
  return claudeReviewOf(pullRequest) === 'success' || hasCodexPassed;
}

/**
 * The added limit lines of a file that no line of the pull request body names beside an owner. The
 * body names a file, not a line, so one owner line covers every limit line the change adds to that file.
 *
 * @param {Pick<BranchChange, 'diff'> & { pullRequest: Pick<PullRequest, 'body'> }} change
 */
export function unownedLimitLines({ diff, pullRequest }) {
  const ownerLines = pullRequest.body.split('\n').filter((line) => NAMES_LIMIT_OWNER.test(line));
  const hasOwner = ({ path }) => ownerLines.some((line) => namesFile(line, path));
  return addedLines(diff).filter((line) => isLimitLine(line) && !hasOwner(line));
}

/** The words with which a body closes an issue on merge, as GitHub reads them. */
const CLOSES_ISSUE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi;

/** The number of each issue `body` closes, once each, in the order the body names them. */
export function closedIssueNumbers(body) {
  return [...new Set([...body.matchAll(CLOSES_ISSUE)].map(([, digits]) => Number(digits)))];
}

/**
 * The scope cuts that name no owner: in the pull request body, in a line the change adds to a
 * document of `isScopeCutDocument`, and in each issue the pull request closes. A cut of
 * `KNOWN_UNOWNED_CUTS` counts too once the change rewrites its first line.
 *
 * @param {Pick<BranchChange, 'diff' | 'documents'> & { pullRequest: Pick<PullRequest, 'body' | 'closedIssues'> }} change
 * @returns {{ where: string, line: number, text: string }[]}
 */
export function unownedScopeCutsOf({ diff, documents, pullRequest }) {
  const added = addedLines(diff);
  const isAdded = (path, line) => added.some((addition) => addition.path === path && addition.line === line);
  const cutsOf = (where, markdown) => unownedScopeCuts(markdown).map((cut) => ({ where, ...cut }));
  return [
    ...cutsOf('the pull request body', pullRequest.body),
    ...documents
      .filter(({ path }) => isScopeCutDocument(path))
      .flatMap(({ path, text }) => cutsOf(path, text).filter(({ line }) => isAdded(path, line))),
    ...pullRequest.closedIssues.flatMap(({ number, body }) => cutsOf(`issue #${number}`, body)),
  ];
}

/**
 * @param {BranchChange} change
 * @returns {string} the report, as Markdown.
 */
export function prStateReport(change) {
  const files = changedEntries(change.nameStatus);
  return [
    '# Pull request state',
    '',
    ...headLines(change),
    '',
    section('Baselines', files.flatMap(baselineEntry)),
    section('Scenes and resources', files.filter(isSceneOrResource).map(fileEntry)),
    section(
      'Added lines that defer work or record a limit',
      addedLines(change.diff).filter(isFlagged).map(quoted)
    ),
    section('Exemption tables edited', files.flatMap(exemptionEntry)),
    section(
      'Test-only exports',
      change.unkeptTestOnlyExports.map((id) => `\`${id}\``)
    ),
    ...pullRequestSections(change),
  ].join('\n');
}

function pullRequestSections(change) {
  if (!change.pullRequest) return [];
  return [
    startupSection(change.pullRequest.startupFailures),
    section('Checks not passed', change.pullRequest.checks.filter(hasNotPassed).map(checkEntry)),
    reviewsSection(change.pullRequest),
    section('Limit lines with no owner in the pull request body', unownedLimitLines(change).map(quoted)),
    section('Scope cuts with no owner', unownedScopeCutsOf(change).map(cutEntry)),
  ];
}

function startupSection(failures) {
  const title = 'Workflow startup failures on its head';
  if (failures === null) {
    return `## ${title}\n\nUnavailable. Could not read workflow runs. Check GitHub Actions read access.\n`;
  }
  return section(title, startupWarnings(failures));
}

function startupWarnings(failures) {
  const groups = Map.groupBy(failures, (run) => JSON.stringify([run.workflow_id, run.head_branch]));
  return [...groups.values()].map((runs) => {
    const { name, head_branch: branch, html_url: url } = runs[0];
    const count = runs.length === 1 ? '1 run' : `${runs.length} runs`;
    return `Warning: \`${name}\` on \`${branch}\` failed to start (${count}). [View run](${url})`;
  });
}

function reviewsSection(pullRequest) {
  const lines = [
    `- Claude review: ${claudeReviewEntry(pullRequest)}`,
    `- Codex review: ${codexReviewEntry(pullRequest)}`,
  ];
  if (!hasPassedReview(pullRequest)) {
    lines.push('', 'No review has passed on the head, so the pull request is not ready.');
  }
  return `## Reviews on its head\n\n${lines.join('\n')}\n`;
}

function claudeReviewEntry(pullRequest) {
  // A `/claude-review` comment runs on the default branch commit, so only a label run shows here.
  return claudeReviewOf(pullRequest) ?? 'not run. Add the `claude-review` label to start it.';
}

function codexReviewEntry({ codexReview, headSha }) {
  if (!codexReview) return 'not run. Comment `@codex review`.';
  if (!isCodexReviewOnHead({ codexReview, headSha })) {
    return `${codexReview.status} on \`${codexReview.commitSha}\`, not on the head. Comment \`@codex review\`.`;
  }
  return codexReview.status;
}

const hasNotPassed = ({ result }) => !PASSED_RESULTS.has(result);

const checkEntry = ({ name, result }) => `\`${name}\`: ${result}`;

function headLines({ head, base, pullRequest, hasUncommittedChanges }) {
  const lines = [
    `- Head: \`${head.sha}\` on \`${head.branch}\``,
    `- Base: \`${base.ref}\` at \`${base.sha}\``,
  ];
  if (pullRequest) lines.push(...pullRequestLines(pullRequest, { head, base }));
  if (hasUncommittedChanges) lines.push(UNCOMMITTED_CHANGES_LINE);
  return lines;
}

/** The export scan reads the files on disk, so only a clean working tree makes it describe the head. */
const UNCOMMITTED_CHANGES_LINE =
  '- The working tree has uncommitted changes. The test-only exports describe it, not the head. Commit or stash first.';

/**
 * The state of the pull request and of its checks. A pull request with another head or another base
 * than the report makes every section below describe another change, so each gets its warning.
 */
function pullRequestLines({ number, draft, mergeableState, headSha, baseBranch, checks }, { head, base }) {
  const lines = [
    `- Pull request #${number}: ${draft ? 'draft' : 'ready'}, mergeable state \`${mergeableState}\``,
  ];
  if (headSha !== head.sha) {
    lines[0] += `. Its head is \`${headSha}\`, not the local head. Push or pull first.`;
  }
  if (!isRefOfBranch(base.ref, baseBranch)) {
    lines.push(`- Its base is \`${baseBranch}\`, not \`${base.ref}\`. Pass \`--base origin/${baseBranch}\`.`);
  }
  return [...lines, checksLine(checks)];
}

/** Whether `ref` names `branch`, as the local branch or as the one on GitHub. */
export const isRefOfBranch = (ref, branch) => ref === branch || ref === `origin/${branch}`;

/** The count of checks for each result, in the order the results first appear. */
function checksLine(checks) {
  const checksOfResult = Map.groupBy(checks, ({ result }) => result);
  const counts = [...checksOfResult].map(([result, { length }]) => `${length} ${result}`);
  return `- Checks on its head: ${counts.join(', ') || 'none'}`;
}

function baselineEntry({ change, path }) {
  const golden = goldenNameOf(path);
  return golden ? [`${change} \`${golden}\``] : [];
}

function isSceneOrResource({ path }) {
  return path.endsWith('.tscn') || path.endsWith('.tres');
}

function fileEntry({ change, path }) {
  return `${change} \`${path}\``;
}

function exemptionEntry({ path }) {
  const exempts = EXEMPTION_TABLES.get(path);
  return exempts ? [`\`${path}\`: ${exempts}`] : [];
}

const cutEntry = ({ where, line, text }) => `\`${where}:${line}\` ${text}`;

const quoted = ({ path, line, text }) => `\`${path}:${line}\` ${text.trim()}`;
