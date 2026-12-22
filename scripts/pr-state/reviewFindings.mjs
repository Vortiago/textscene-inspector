import { CODEX_LOGIN } from './prState.mjs';

/**
 * @typedef {object} Finding
 * @property {string} ref - what the `Comment` cell of its row holds: the id of a GitHub comment, or a local reference.
 * @property {string} [author]
 * @property {string} [place]
 * @property {string} commit - the commit the reviewer read.
 * @property {boolean} isOnAddedLine - false only where the reviewer named a line the change left alone.
 * @property {boolean} [needsRow] - whether the table must say what was done with it.
 * @property {string} [url]
 */

const REVIEWER_BOTS = new Set(['claude[bot]', CODEX_LOGIN]);

/** The repository is public, so a passer-by's comment asks for no row. */
const isReviewer = ({ user, author_association: association }) =>
  REVIEWER_BOTS.has(user?.login) || association === 'OWNER';

/**
 * The findings of the reviewers' comments, replies left out. The words of a comment stay on GitHub.
 *
 * @param {string} text - the comments, as `gh api --paginate --slurp` gives them.
 * @param {number} count - how many GitHub says the pull request holds: a page that does not arrive gives no error.
 * @returns {Finding[]}
 */
export function parseReviewComments(text, count) {
  const comments = JSON.parse(text).flat();
  if (comments.length < count) {
    throw new Error(`expected the ${count} review comments of the pull request, read ${comments.length}`);
  }
  return comments
    .filter((comment) => !comment.in_reply_to_id && isReviewer(comment))
    .map(
      ({ id, user, path, original_line: line, original_commit_id: commit, diff_hunk: hunk, html_url }) => ({
        ref: String(id),
        author: user.login,
        place: line ? `${path}:${line}` : path,
        commit,
        isOnAddedLine: !hunk.split('\n').at(-1).startsWith(' '),
        needsRow: true,
        url: html_url,
      })
    );
}

/** `<commit>-<group>.<number>`, which `pnpm review:local` gives a finding. */
const LOCAL_REFERENCE = /^([0-9a-f]{8})-\d+\.\d+$/;

/**
 * The finding a local reference names, for a row whose log went with its container.
 *
 * @returns {Finding | undefined}
 */
export function localFindingOf(ref) {
  const commit = LOCAL_REFERENCE.exec(ref)?.[1];
  return commit && { ref, commit, isOnAddedLine: true };
}
