import { CODEX_LOGIN } from './prState.mjs';

/**
 * The first and the last line a comment covers, in the commit its reviewer read.
 *
 * @typedef {{ path: string, first: number, last: number }} CoveredLines
 */

/**
 * @typedef {object} Finding
 * @property {string} ref - the `Comment` cell of its row: a GitHub comment's id, or a local reference.
 * @property {string} [author]
 * @property {string} [place]
 * @property {string} commit - the commit the reviewer read.
 * @property {boolean} [isOnGitHub] - whether a comment holds it, so that a fetch finds its commit.
 * @property {CoveredLines | null} [lines] - of a GitHub comment. Null counts as a changed line.
 * @property {boolean} [isOnChangedLine] - false only where the reviewer named lines the change left alone.
 * @property {boolean} [isPreExisting] - whether the reviewer says that main has the fault too.
 * @property {boolean} [isNit] - whether the reviewer calls it one, so that the change can leave it.
 * @property {boolean} [needsRow] - whether the table must say what was done with it.
 * @property {string} [url]
 */

const CLAUDE_LOGIN = 'claude[bot]';
const REVIEWER_BOTS = new Set([CLAUDE_LOGIN, CODEX_LOGIN]);

/** The severity of REVIEW.md that a Claude comment starts with, after an emoji and in bold or not. */
const PRE_EXISTING = /^\W*Pre-existing\b/;
const NIT = /^\W*Nit\b/;

/** The repository is public, so a passer-by's comment asks for no row. */
const isReviewer = ({ user, author_association: association }) =>
  REVIEWER_BOTS.has(user?.login) || association === 'OWNER';

/** The lines a comment covers in the new file, or null for one on a removed line or on a whole file. */
function coveredLines(comment) {
  const { path, side, start_side: startSide, original_line: last, original_start_line: first } = comment;
  const isOnRemovedLine = side === 'LEFT' || startSide === 'LEFT';
  return last && !isOnRemovedLine ? { path, first: first ?? last, last } : null;
}

/**
 * The findings of the reviewers' comments, replies left out: of a comment's words, its severity alone.
 *
 * @param {string} text - the comments, as `gh api --paginate --slurp` gives them.
 * @param {number} count - how many GitHub says there are: a page that does not arrive gives no error.
 * @returns {Finding[]}
 */
export function parseReviewComments(text, count) {
  const comments = JSON.parse(text).flat();
  if (comments.length < count) {
    throw new Error(`expected the ${count} review comments of the pull request, read ${comments.length}`);
  }
  return comments
    .filter((comment) => !comment.in_reply_to_id && isReviewer(comment))
    .map((comment) => {
      const {
        id,
        user,
        body,
        path,
        original_line: line,
        original_commit_id: commit,
        html_url: url,
      } = comment;
      const isClaudes = user.login === CLAUDE_LOGIN;
      return {
        ref: String(id),
        author: user.login,
        place: line ? `${path}:${line}` : path,
        commit,
        isOnGitHub: true,
        isPreExisting: isClaudes && PRE_EXISTING.test(body),
        isNit: isClaudes && NIT.test(body),
        lines: coveredLines(comment),
        needsRow: true,
        url,
      };
    });
}
