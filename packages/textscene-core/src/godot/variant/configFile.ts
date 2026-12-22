import { stripEdges } from '../string/string.js';
import { readAssignmentName } from './assignmentName.js';
import { ParseError, refusalOf } from './parseError.js';
import { ValueReader } from './strToVar.js';
import { Tokens } from './tokens.js';
import { scanValueChunk, stripLineComment } from './valueScan.js';
import { VARIANT_TYPE } from './variantType.js';

export interface ConfigAssignment {
  /** The heading above it, empty above the first one. */
  readonly section: string;
  readonly key: string;
  /** A string decoded, any other value as written without its comments, and null for a Nil. */
  readonly value: string | null;
  /** The value as written, a string with its quotes. */
  readonly written: string;
}

export interface ConfigFile {
  readonly assignments: readonly ConfigAssignment[];
  /** Where Godot refuses the text. It reads no assignment from there on. */
  readonly refusal?: { readonly message: string; readonly line: number };
}

/**
 * `VariantParser::parse_tag_assign_eof` project_settings.cpp:964
 *
 * @canonical Read a Godot configuration file, such as a project file
 */
export function readConfigFile(text: string): ConfigFile {
  const assignments: ConfigAssignment[] = [];
  let section = '';
  let at = 0;
  let line = 1;
  try {
    for (;;) {
      const name = readAssignmentName(text, at, line);
      if ('stoppedAt' in name) return { assignments };
      line = name.godotLine;
      if ('error' in name) throw new ParseError(name.error);
      if ('headingAt' in name) {
        const heading = readSimpleTag(text, name.headingAt);
        // project_settings.cpp:985
        section = heading.name || section;
        at = heading.end;
        continue;
      }
      const tokens = new Tokens(text, name.afterEquals, line);
      try {
        const value = readValue(text, tokens);
        if (name.key !== '') assignments.push({ section, key: name.key, ...value });
      } finally {
        at = tokens.offset;
        line = tokens.line;
      }
    }
  } catch (error) {
    return { assignments, refusal: { message: refusalOf(error).message, line } };
  }
}

// variant_parser.cpp:1757
function readSimpleTag(text: string, open: number): { name: string; end: number } {
  let close = text.indexOf(']', open);
  while (text[close - 1] === '\\') close = text.indexOf(']', close + 1);
  if (close === -1) throw new ParseError('Unexpected EOF while parsing simple tag');
  return { name: stripEdges(text.slice(open + 1, close)), end: close + 1 };
}

function readValue(text: string, tokens: Tokens): Pick<ConfigAssignment, 'value' | 'written'> {
  const first = tokens.next();
  const start = tokens.tokenStart.offset;
  const value = new ValueReader(tokens, {}).value(first);
  const written = withoutComments(text.slice(start, tokens.offset));
  switch (value.type) {
    case VARIANT_TYPE.NIL:
      return { value: null, written };
    case VARIANT_TYPE.STRING:
    case VARIANT_TYPE.STRING_NAME:
      return { value: value.value, written };
    default:
      return { value: written, written };
  }
}

function withoutComments(value: string): string {
  if (!value.includes(';')) return value;
  let inString = false;
  const lines = value.split('\n').map((line) => {
    const code = stripLineComment(line, inString);
    ({ inString } = scanValueChunk(code, { inString, depth: 0 }));
    return code;
  });
  return lines.join('\n');
}
