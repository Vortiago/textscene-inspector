import { CODEX_LOGIN } from './prState.mjs';

/**
 * @typedef {object} Finding
 * @property {string} ref - the `Comment` cell of its row: a GitHub comment's id, or a local reference.
 * @property {string} [author]
 * @property {string} [place]
 * @property {string} commit - the commit the reviewer read.
 * @property {boolean} [isOnGitHub] - whether a comment holds it, so that a fetch finds its commit.
 * @property {boolean} isOnAddedLine - false only where the reviewer named a line the change left alone.
 * @property {boolean} [needsRow] - whether the table must say what was done with it.
 * @property {string} [url]
 */

const REVIEWER_BOTS = new Set(['claude[bot]', CODEX_LOGIN]);

/** The repository is public, so a passer-by's comment asks for no row. */
const isReviewer = ({ user, author_association: association }) =>
  REVIEWER_BOTS.has(user?.login) || association === 'OWNER';

/** The header of a hunk, and git's note on a file with no last newline. */
const NO_LINE_OF_THE_FILE = /^(?:@@|\\)/;

/** The lines a comment covers: the last ones of its hunk, with each line the change removed between them. */
function coveredLines({ diff_hunk: hunk, original_line: last, original_start_line: first }) {
  const lines = hunk.split('\n').filter((line) => !NO_LINE_OF_THE_FILE.test(line));
  let left = last && first ? last - first + 1 : 1;
  let start = lines.length;
  while (left > 0 && start > 0) {
    start -= 1;
    if (!lines[start].startsWith('-')) left -= 1;
  }
  return lines.slice(start);
}

const isUntouched = (line) => line.startsWith(' ');

/** From a removed line to an added one, the numbers count lines of two files, with the change between. */
const isAcrossSides = ({ side, start_side: startSide }) => Boolean(startSide) && startSide !== side;

/**
 * The findings of the reviewers' comments, replies left out. The words of a comment stay on GitHub.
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
      const { id, user, path, original_line: line, original_commit_id: commit, html_url: url } = comment;
      return {
        ref: String(id),
        author: user.login,
        place: line ? `${path}:${line}` : path,
        commit,
        isOnGitHub: true,
        isOnAddedLine: isAcrossSides(comment) || !coveredLines(comment).every(isUntouched),
        needsRow: true,
        url,
      };
    });
}
