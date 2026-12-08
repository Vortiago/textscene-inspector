import { DEFAULT_COLOR, htmlColor } from '../math/color.js';
import { isTokenGap } from './tokenGap.js';

export type Token =
  | { kind: 'curlyOpen' | 'curlyClose' | 'bracketOpen' | 'bracketClose' | 'parenOpen' | 'parenClose' }
  | { kind: 'colon' | 'comma' | 'period' | 'equal' | 'eof' }
  | { kind: 'identifier'; text: string }
  | { kind: 'string' | 'stringName'; text: string }
  | { kind: 'number'; value: number; isFloat: boolean; integer64?: bigint }
  | { kind: 'color'; value: readonly number[] }
  | { kind: 'error'; message: string };

/** A token `get_token` refuses: the reader sees a `TK_ERROR` token, and the message stays beside it. */
class TokenError extends Error {}

export const UNTERMINATED_STRING = 'Unterminated string';

/** `VariantParser::tk_name`, the name a message gives each token (`variant_parser.cpp:129-147`). */
const TOKEN_NAMES: Readonly<Record<Token['kind'], string>> = {
  curlyOpen: "'{'",
  curlyClose: "'}'",
  bracketOpen: "'['",
  bracketClose: "']'",
  parenOpen: "'('",
  parenClose: "')'",
  identifier: 'identifier',
  string: 'string',
  stringName: 'string_name',
  number: 'number',
  color: 'color',
  colon: "':'",
  comma: "','",
  period: "'.'",
  equal: "'='",
  eof: 'EOF',
  error: 'ERROR',
};

/** `parse_value`'s refusal of a token no value starts with (`variant_parser.cpp:1638`). */
export function expectedValue(kind: Token['kind']): string {
  return `Expected value, got '${TOKEN_NAMES[kind]}'`;
}

/** The refusal of a key with no value before the end of the text. */
export const VALUE_AT_END = expectedValue('eof');

/** `parse_tag`'s refusal of text where a tag opens, and a packed array's of a missing `[`. */
export const EXPECTED_TAG_OPEN = "Expected '['";

/** The kinds `ValueReader.value` reads a value from. */
export const VALUE_STARTS: ReadonlySet<Token['kind']> = new Set([
  'curlyOpen',
  'bracketOpen',
  'identifier',
  'number',
  'string',
  'stringName',
  'color',
]);

const PUNCTUATION: Readonly<Record<string, Token['kind']>> = {
  '{': 'curlyOpen',
  '}': 'curlyClose',
  '[': 'bracketOpen',
  ']': 'bracketClose',
  '(': 'parenOpen',
  ')': 'parenClose',
  ':': 'colon',
  ',': 'comma',
  '.': 'period',
  '=': 'equal',
};

const ESCAPES: Readonly<Record<string, number>> = { b: 8, t: 9, n: 10, f: 12, r: 13 };

const isDigit = (c: string) => c >= '0' && c <= '9';
const isHexDigit = (c: string) => isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
const isIdentifierStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';

const INT64_MAX = 2n ** 63n - 1n;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX_TENTH = INT64_MAX / 10n;
const INT64_SAFE_DIGITS = 18;

/**
 * variant_parser.cpp:487-490, ustring.cpp:2653-2669
 * @canonical The signed 64-bit value of an integer token
 */
export function integerToken64(text: string): bigint {
  const negative = text[0] === '-';
  const digitStart = negative || text[0] === '+' ? 1 : 0;
  if (text.length - digitStart <= INT64_SAFE_DIGITS) return BigInt(text);
  let value = 0n;
  for (let i = digitStart; i < text.length; i++) {
    if (value > INT64_MAX_TENTH) return negative ? INT64_MIN : INT64_MAX;
    value = BigInt.asIntN(64, value * 10n + BigInt(text[i]!));
  }
  return negative ? BigInt.asIntN(64, -value) : value;
}

/**
 * True when a string escapes the newline at `at`, so Godot's counter skips it (variant_parser.cpp:386).
 *
 * @canonical Whether a string escapes a newline
 */
export function isEscapedNewline(text: string, at: number): boolean {
  let backslashes = 0;
  while (text[at - 1 - backslashes] === '\\') backslashes++;
  return backslashes % 2 === 1;
}

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();

/** The string a token builds: raw text as the stream reads it, and each code an escape names. */
interface GodotString {
  addRaw(text: string): void;
  addCode(code: number): void;
  read(): string;
}

/** A file is `StreamFile`, `str_to_var` text is `StreamString`: only a file re-reads escapes as UTF-8. */
export type GodotStream = 'file' | 'string';

/** A file's string: each escape one Latin-1 byte, all bytes read as UTF-8 (variant_parser.cpp:399-403). */
class GodotFileString implements GodotString {
  private readonly bytes: number[] = [];
  /** Raw text not yet encoded, so a surrogate pair reaches the encoder whole. Cleared by `encodeRaw`. */
  private raw = '';

  addRaw(text: string): void {
    this.raw += text;
  }

  /** NUL or past U+10FFFF is U+FFFD, and `ascii` writes past 0xFF as a space (ustring.cpp:199, :1707). */
  addCode(code: number): void {
    this.encodeRaw();
    this.bytes.push(code > 0 && code <= 0xff ? code : 0x20);
  }

  read(): string {
    this.encodeRaw();
    const text = UTF8_DECODER.decode(Uint8Array.from(this.bytes), { stream: true });
    // A sequence the end cuts off is one U+FFFD to TextDecoder, but one per byte to Godot (ustring.cpp:1847).
    return UTF8_DECODER.decode() ? text + '�'.repeat(this.cutSequenceLength()) : text;
  }

  private encodeRaw(): void {
    for (const byte of UTF8_ENCODER.encode(this.raw)) this.bytes.push(byte);
    this.raw = '';
  }

  /** The bytes from the last lead byte on: the sequence the end cuts off, when TextDecoder holds one. */
  private cutSequenceLength(): number {
    let lead = this.bytes.length - 1;
    while (this.bytes[lead]! < 0xc0) lead--;
    return this.bytes.length - lead;
  }
}

/** A `StreamString` string: each escape one code point, NUL, a surrogate or past U+10FFFF as U+FFFD. */
class GodotTextString implements GodotString {
  private text = '';

  addRaw(text: string): void {
    this.text += text;
  }

  /** `append_utf32` replaces each code it refuses (ustring.cpp:199-213). */
  addCode(code: number): void {
    const isRefused = code === 0 || (code & 0xfffff800) === 0xd800 || code > 0x10ffff;
    this.text += isRefused ? '\uFFFD' : String.fromCodePoint(code);
  }

  read(): string {
    return this.text;
  }
}

const STRINGS: Readonly<Record<GodotStream, new () => GodotString>> = {
  file: GodotFileString,
  string: GodotTextString,
};

/** One token at a time over `text` from `at`, as `get_token` reads a stream, counting lines as it does. */
export class Tokens {
  constructor(
    private readonly text: string,
    private at = 0,
    private lineAt = 1,
    private readonly stream: GodotStream = 'file'
  ) {}

  private startAt = 0;
  private startLine = 0;

  /** Where the last token read starts, and its line. */
  get tokenStart(): { readonly offset: number; readonly line: number } {
    return { offset: this.startAt, line: this.startLine };
  }

  /** The line Godot's counter stands on: a `\n` read as white space, in a comment or in a string counts. */
  get line(): number {
    return this.lineAt;
  }

  /** Whether the next token is `(`, read without consuming it. */
  opensParen(): boolean {
    let at = this.at;
    while (at < this.text.length && this.text.charCodeAt(at) !== 0 && isTokenGap(this.text.charCodeAt(at)))
      at++;
    return this.text[at] === '(';
  }

  /** The offset of the next character to read. */
  get offset(): number {
    return this.at;
  }

  /** `Stream::is_eof`: true once a read has found the end, not when the last character is read. */
  get isEof(): boolean {
    return this.at > this.text.length;
  }

  private char(): string {
    return this.text[this.at++] ?? '';
  }

  next(): Token {
    try {
      return this.token();
    } catch (error) {
      if (error instanceof TokenError) return { kind: 'error', message: error.message };
      throw error;
    }
  }

  private token(): Token {
    for (;;) {
      this.startAt = this.at;
      this.startLine = this.lineAt;
      const c = this.char();
      // A NUL ends the stream for `get_token`, as the end of the text does (variant_parser.cpp:182).
      if (c === '' || c === '\0') return { kind: 'eof' };
      const punctuation = PUNCTUATION[c];
      if (punctuation) return { kind: punctuation } as Token;
      if (c === ';') {
        this.skipComment();
        continue;
      }
      if (c === '#') return this.color();
      if (c === '&' || c === '@') {
        if (this.char() !== '"') throw new TokenError(`Expected '"' after '&'`);
        return { kind: 'stringName', text: this.quoted() };
      }
      if (c === '"') return { kind: 'string', text: this.quoted() };
      if (c === '\n') this.lineAt++;
      if (isTokenGap(c.charCodeAt(0))) continue;
      return this.word(c);
    }
  }

  private skipComment(): void {
    while (this.at < this.text.length) {
      if (this.char() !== '\n') continue;
      this.lineAt++;
      return;
    }
  }

  private color(): Token {
    let html = '';
    while (this.at < this.text.length && isHexDigit(this.text[this.at]!)) html += this.char();
    // A colour that runs to the end of the text reads as the end: `variant_parser.cpp:246-248`.
    if (this.at >= this.text.length) return { kind: 'eof' };
    if (this.text[this.at] === '\0') this.at++;
    const { r, g, b, a } = htmlColor(`#${html}`) ?? DEFAULT_COLOR;
    return { kind: 'color', value: [r, g, b, a].map(Math.fround) };
  }

  /** The body of a string after its opening quote, escapes read (`variant_parser.cpp:276-385`). */
  private quoted(): string {
    const plain = this.plainQuoted();
    if (plain !== null) return plain;
    const text = new STRINGS[this.stream]();
    let lead = 0;
    for (;;) {
      const c = this.char();
      if (c === '' || c === '\0') throw new TokenError(UNTERMINATED_STRING);
      if (c === '"') break;
      if (c !== '\\') {
        if (lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired lead surrogate');
        // Only an unescaped newline counts (`variant_parser.cpp:387-389`).
        if (c === '\n') this.lineAt++;
        text.addRaw(c);
        continue;
      }
      const code = this.escaped();
      if (typeof code === 'string') {
        if (lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired lead surrogate');
        text.addRaw(code);
        continue;
      }
      if ((code & 0xfffffc00) === 0xd800) {
        if (lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired lead surrogate');
        lead = code;
        continue;
      }
      if ((code & 0xfffffc00) === 0xdc00) {
        if (!lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired trail surrogate');
        text.addCode((lead << 10) + code - ((0xd800 << 10) + 0xdc00 - 0x10000));
        lead = 0;
        continue;
      }
      if (lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired lead surrogate');
      text.addCode(code);
    }
    if (lead) throw new TokenError('Invalid UTF-16 sequence in string, unpaired lead surrogate');
    return text.read();
  }

  /** A string with no escape, sliced whole: most strings, read once per heading of every parse. */
  private plainQuoted(): string | null {
    const close = this.text.indexOf('"', this.at);
    if (close === -1) return null;
    const body = this.text.slice(this.at, close);
    // The UTF-8 re-read drops a leading BOM (ustring.cpp:1755), so such a string takes the slow path.
    if (body.includes('\\') || body.includes('\0') || body.startsWith('\uFEFF')) return null;
    for (let at = body.indexOf('\n'); at !== -1; at = body.indexOf('\n', at + 1)) this.lineAt++;
    this.at = close + 1;
    return body;
  }

  /** The code an escape names, or the text of an escaped character Godot reads as written. */
  private escaped(): number | string {
    const next = this.char();
    if (next === '' || next === '\0') throw new TokenError(UNTERMINATED_STRING);
    if (next !== 'u' && next !== 'U') return ESCAPES[next] ?? next;
    let code = 0;
    for (let i = 0; i < (next === 'U' ? 6 : 4); i++) {
      const digit = this.char();
      if (digit === '' || digit === '\0') throw new TokenError(UNTERMINATED_STRING);
      if (!isHexDigit(digit)) throw new TokenError('Malformed hex constant in string');
      code = code * 16 + Number.parseInt(digit, 16);
    }
    return code;
  }

  private word(first: string): Token {
    let text = '';
    let c = first;
    if (c === '-') {
      text = '-';
      c = this.char();
    }
    if (isDigit(c)) return this.number(text, c);
    if (!isIdentifierStart(c)) throw new TokenError('Unexpected character');
    while (isIdentifierStart(c) || (text.length > 0 && text !== '-' && isDigit(c))) {
      text += c;
      c = this.char();
    }
    this.unread(c);
    return { kind: 'identifier', text };
  }

  /** `variant_parser.cpp:412-482`. */
  private number(sign: string, first: string): Token {
    let text = sign;
    let c = first;
    let reading: 'int' | 'dec' | 'exp' = 'int';
    let isFloat = false;
    let hasExpSign = false;
    let hasExpDigit = false;
    for (;;) {
      if (reading === 'int' && !isDigit(c)) {
        if (c === '.') reading = 'dec';
        else if (c === 'e' || c === 'E') reading = 'exp';
        else break;
        isFloat = true;
      } else if (reading === 'dec' && !isDigit(c)) {
        if (c === 'e' || c === 'E') reading = 'exp';
        else break;
      } else if (reading === 'exp') {
        if (isDigit(c)) hasExpDigit = true;
        else if ((c === '-' || c === '+') && !hasExpSign && !hasExpDigit) hasExpSign = true;
        else break;
      }
      text += c;
      c = this.char();
    }
    this.unread(c);
    if (isFloat) return { kind: 'number', value: Number.parseFloat(text), isFloat: true };
    const integer64 = integerToken64(text);
    const value = Number(integer64);
    if (Number.isSafeInteger(value)) return { kind: 'number', value, isFloat: false };
    return { kind: 'number', value, isFloat: false, integer64 };
  }

  // `saved` holds no NUL (variant_parser.cpp:166), so a NUL that ends a word or a number is dropped.
  private unread(c: string): void {
    if (c !== '' && c !== '\0') this.at--;
  }
}
