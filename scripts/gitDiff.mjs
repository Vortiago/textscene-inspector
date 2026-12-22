/** A user's git configuration can colour a diff, rename its prefixes or hand it to another program. */
export const PLAIN_DIFF = ['--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];

/** A hunk header, `@@ -a,b +c,d @@`: the removed count, the first new line and the added count. */
const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Git ends a file header with a tab when its path holds a space. */
const PATH_SPACE_TAB = /\t$/;

const C_ESCAPES = { n: '\n', t: '\t', r: '\r' };

/** Git quotes a path with a quote, a backslash or a control character, in C escapes and octal bytes. */
function unquotedPath(path) {
  if (!path.startsWith('"')) return path;
  const parts = path.slice(1, -1).split(/(\\[0-7]{3}|\\.)/);
  const bytes = parts.map((part) => {
    if (/^\\[0-7]{3}$/.test(part)) return Buffer.from([parseInt(part.slice(1), 8)]);
    if (part.startsWith('\\')) return Buffer.from(C_ESCAPES[part[1]] ?? part[1]);
    return Buffer.from(part);
  });
  return Buffer.concat(bytes).toString('utf8');
}

/** Git leaves a count of 1 out of a hunk header. */
const countOf = (digits) => (digits === undefined ? 1 : Number(digits));

/** Each hunk of a unified diff, by its lines in the new file. An added `+++ ` in a body is no header. */
export function hunksOf(diff) {
  const hunks = [];
  let path = '';
  let oldLeft = 0;
  let newLeft = 0;
  for (const text of diff.split('\n')) {
    if (oldLeft + newLeft > 0) {
      hunks.at(-1).body.push(text);
      const sign = text[0];
      if (sign === '-' || sign === ' ') oldLeft -= 1;
      if (sign === '+' || sign === ' ') newLeft -= 1;
      continue;
    }
    const header = HUNK_HEADER.exec(text);
    if (header) {
      oldLeft = countOf(header[1]);
      newLeft = countOf(header[3]);
      hunks.push({ path, start: Number(header[2]), count: newLeft, body: [] });
    } else if (text.startsWith('+++ ')) {
      path = unquotedPath(text.slice('+++ '.length).replace(PATH_SPACE_TAB, '')).slice('b/'.length);
    }
  }
  return hunks;
}

function addedIn({ path, start, body }) {
  const added = [];
  let line = start;
  for (const text of body) {
    if (text.startsWith('+')) added.push({ path, line, text: text.slice(1) });
    if (!text.startsWith('-') && !text.startsWith('\\')) line += 1;
  }
  return added;
}

/**
 * Each `{ path, line, text }` a diff adds.
 *
 * @canonical Read the lines a unified diff adds
 */
export const addedLines = (diff) => hunksOf(diff).flatMap(addedIn);

/** One line of `git diff --raw`: the modes, git's hashes of the two contents, the status and the path. */
const RAW_CHANGE = /^:\d+ \d+ (\w+) (\w+) \w+\t(.*)$/;

/**
 * The hashes of each changed file before and after, which name its edit whatever commits hold it.
 *
 * @canonical Name the edit of each file in a `git diff --raw --no-abbrev`
 */
export const contentEdits = (diff) =>
  new Map(
    diff
      .split('\n')
      .map((line) => RAW_CHANGE.exec(line))
      .filter(Boolean)
      .map(([, before, after, path]) => [path, `${before}..${after}`])
  );
