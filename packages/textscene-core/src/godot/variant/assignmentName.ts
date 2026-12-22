import { isTokenGap } from './tokenGap.js';
import { Tokens } from './tokens.js';

type AssignmentName =
  | { key: string; keyEnd: number; afterEquals: number; godotLine: number }
  | { headingAt: number; godotLine: number }
  | { error: string; offset: number; godotLine: number }
  | { stoppedAt: number };

// variant_parser.cpp:1890
/**
 * From `at`, the name before the next `=`, quoted or not, or the heading there.
 *
 * @canonical Read an assignment's name as Godot's tag parser does
 */
export function readAssignmentName(text: string, at: number, godotLine: number): AssignmentName {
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
