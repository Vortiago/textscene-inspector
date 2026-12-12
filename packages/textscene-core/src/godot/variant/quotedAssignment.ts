import { isTokenGap } from './tokenGap.js';
import { Tokens } from './tokens.js';

type QuotedAssignment =
  | { key: string; keyEnd: number; afterEquals: number; godotLine: number }
  | { headingAt: number; godotLine: number }
  | { error: string; offset: number; godotLine: number }
  | { stoppedAt: number };

/** Starting at the first quote, reads an assignment name as `parse_tag_assign_eof` does. */
export function readQuotedAssignment(text: string, at: number, godotLine: number): QuotedAssignment {
  let key = '';
  let keyEnd = at;
  while (at < text.length) {
    const c = text[at]!;
    if (c === '"') {
      const tokens = new Tokens(text, at, godotLine);
      const token = tokens.next();
      if (token.kind !== 'string') {
        const error = token.kind === 'error' ? token.message : 'Error reading quoted string';
        return { error, offset: tokens.offset - 1, godotLine: tokens.line };
      }
      // The quoted string replaces any prefix (variant_parser.cpp:1933–1946).
      key = token.text;
      keyEnd = at = tokens.offset;
      godotLine = tokens.line;
      continue;
    }
    if (c === ';') {
      at = text.indexOf('\n', at + 1);
      if (at < 0) return { stoppedAt: text.length };
      continue;
    }
    if (c === '=') return { key, keyEnd, afterEquals: at + 1, godotLine };
    if (c === '[' && key === '') return { headingAt: at, godotLine };
    if (c === '\n') godotLine++;
    if (!isTokenGap(c.charCodeAt(0))) {
      key += c;
      keyEnd = at + 1;
    }
    at++;
  }
  return { stoppedAt: at };
}
