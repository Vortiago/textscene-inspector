import { GodotError, ParseError, refusalOf, type ParseErrorCode } from './parseError.js';
import { ValueReader, type VariantReading } from './strToVar.js';
import { EXPECTED_TAG_OPEN, Tokens } from './tokens.js';

/** A field value as written: its source span, and the line Godot's counter stands on at its first token. */
export interface TagField {
  readonly key: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
}

/**
 * The field of `key` a tag keeps: `parse_tag` maps its fields, so a later one wins (variant_parser.cpp:1868).
 *
 * @canonical The field of a key that Godot's tag map keeps
 */
export function keptField(fields: readonly TagField[], key: string): TagField | undefined {
  for (let at = fields.length - 1; at >= 0; at--) if (fields[at]!.key === key) return fields[at];
  return undefined;
}

/** A tag's fields in order, and the one whose value it stops in, which ends at the refused token. */
export interface TagFields {
  readonly fields: readonly TagField[];
  readonly unfinished?: TagField | undefined;
}

/** A tag that reads: its name, its fields, the offset just past its `]`, and Godot's line there. */
export interface ReadTag extends TagFields {
  readonly name: string;
  readonly end: number;
  readonly endLine: number;
}

/** A tag that stops: Godot's message, code and line, what it read, and the offset of its last token. */
export interface RefusedTag extends TagFields {
  readonly name: string | undefined;
  readonly error: string;
  readonly code: ParseErrorCode;
  readonly line: number;
  readonly stop: number;
}

/** What `parse_tag` has read so far, kept so a refusal can report it. */
interface TagDraft {
  name?: string;
  fields: TagField[];
  unfinished?: TagField | undefined;
}

/** The resource parser of each tag after the header: an id reads as `ext_func` reads it. */
export const SECTION_READING: VariantReading = { resourceOf: () => null };

/** The header's: it has none (resource_format_text.cpp:1131), so a reference reads as a `Resource()` path. */
export const HEADER_READING: VariantReading = {};

/**
 * `parse_tag` from `start`, on line `line` (variant_parser.cpp:1874). Null at the end, as `ERR_FILE_EOF`.
 *
 * @canonical Read a heading tag as Godot's tag parser does
 */
export function readTag(
  text: string,
  start: number,
  line: number,
  reading: VariantReading
): ReadTag | RefusedTag | null {
  const tokens = new Tokens(text, start, line);
  const tag: TagDraft = { fields: [] };
  try {
    const open = tokens.next();
    if (open.kind === 'eof') return null;
    if (open.kind !== 'bracketOpen') throw new ParseError(EXPECTED_TAG_OPEN);
    readBody(tokens, new ValueReader(tokens, reading), tag);
    return { name: tag.name!, fields: tag.fields, end: tokens.offset, endLine: tokens.line };
  } catch (error) {
    const { message, code } = refusalOf(error);
    const stop = tokens.tokenStart.offset;
    return {
      name: tag.name,
      error: message,
      code,
      line: tokens.line,
      fields: tag.fields,
      unfinished: tag.unfinished && { ...tag.unfinished, end: stop },
      stop,
    };
  }
}

/** `_parse_tag` after its `[`, writing the name and each field into `tag` as it reads them. */
function readBody(tokens: Tokens, values: ValueReader, tag: TagDraft): void {
  const first = tokens.next();
  if (first.kind !== 'identifier') throw new ParseError('Expected identifier (tag name)');
  tag.name = first.text;
  // `[someprop.Android]`: a `.` or a `:` right after the name joins the next identifier to it.
  let isNaming = true;
  for (;;) {
    if (tokens.isEof)
      throw new ParseError(`Unexpected EOF while parsing tag '${tag.name}'`, GodotError.FileCorrupt);
    let token = tokens.next();
    if (token.kind === 'bracketClose') return;
    if (isNaming && (token.kind === 'period' || token.kind === 'colon')) {
      tag.name += token.kind === 'period' ? '.' : ':';
      token = tokens.next();
    } else isNaming = false;
    if (token.kind !== 'identifier') throw new ParseError('Expected identifier');
    if (isNaming) {
      tag.name += token.text;
      continue;
    }
    if (tokens.next().kind !== 'equal') throw new ParseError("Expected '=' after identifier");
    readField(tokens, values, tag, token.text);
  }
}

/** One field's value, read from the token after its `=`. */
function readField(tokens: Tokens, values: ValueReader, tag: TagDraft, key: string): void {
  const valueToken = tokens.next();
  const { offset: start, line } = tokens.tokenStart;
  const field = { key, start, end: start, line };
  tag.unfinished = field;
  values.value(valueToken);
  field.end = tokens.offset;
  tag.fields.push(field);
  tag.unfinished = undefined;
}
