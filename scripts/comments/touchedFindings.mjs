import { commentBlocks } from './commentBlocks.mjs';
import { commentFindings } from './commentRules.mjs';

const SOURCE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
/** A generator writes every comment of its file, and its stamp in the first 300 characters. */
const GENERATED_STAMP = /^\s*(?:\/\/|\/?\*+)\s*(?:AUTO-)?GENERATED\b/m;
const STAMP_SEARCH_CHARS = 300;
/** A line that adds only a JSDoc tag, or only a marker, leaves the prose a reader reads as it was. */
const TAG_OR_MARKER_LINE = /^\s*(?:\/\*\*|\*\/|\*\s*@[a-zA-Z]+(?![\w/.-])[^\n]*|\*)\s*$/;

export function isCheckedSource(path) {
  return SOURCE.test(path);
}

/** @canonical Whether a source file carries a generator's stamp */
export function isGenerated(text) {
  return GENERATED_STAMP.test(text.slice(0, STAMP_SEARCH_CHARS));
}

/** The findings in each comment whose prose holds a 1-based line of `added`, or every one for `'all'`. */
export function touchedFindings(text, path, added, printWidth) {
  if (isGenerated(text)) return [];
  const lines = text.split('\n');
  const isProseAdded = (line) => added.has(line) && !TAG_OR_MARKER_LINE.test(lines[line - 1] ?? '');
  const isTouched = (block) => {
    if (added === 'all') return true;
    for (let line = block.startLine; line <= block.endLine; line++) if (isProseAdded(line)) return true;
    return false;
  };
  return commentBlocks(path, text)
    .filter(isTouched)
    .flatMap((block) =>
      commentFindings(block, printWidth).map((finding) => ({ path, line: block.startLine, ...finding }))
    );
}
