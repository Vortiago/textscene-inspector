import { describe, expect, it } from 'vitest';
import {
  INITIAL_SCAN_STATE,
  isIncompleteState,
  scanValueChunk,
  stripLineComment,
  withoutComments,
} from './valueScan';

describe('scanValueChunk', () => {
  const scan = (...lines: string[]) =>
    lines.reduce((state, line) => scanValueChunk(line, state), INITIAL_SCAN_STATE);

  it('ends a value whose brackets and quotes all close', () => {
    expect(isIncompleteState(scan('{"a": [Vector2(1, 2)]}'))).toBe(false);
  });
  it('keeps a value open until its last bracket closes on a later line', () => {
    expect(isIncompleteState(scan('{', '"events": ['))).toBe(true);
    expect(isIncompleteState(scan('{', '"events": [', ']', '}'))).toBe(false);
  });
  it('keeps a string open over a line, where a bracket counts for nothing', () => {
    expect(scan('"first (', 'still [')).toEqual({ inString: true, depth: 0 });
  });
  it('takes an escaped quote as part of the string', () => {
    expect(scan(String.raw`"a \" b`).inString).toBe(true);
    expect(scan(String.raw`"a \\"`).inString).toBe(false);
  });
});

describe('isIncompleteState', () => {
  it('is false for a value with nothing open', () => {
    expect(isIncompleteState(INITIAL_SCAN_STATE)).toBe(false);
  });

  it('is true in an open string and in an open bracket', () => {
    expect(isIncompleteState({ inString: true, depth: 0 })).toBe(true);
    expect(isIncompleteState({ inString: false, depth: 1 })).toBe(true);
  });

  it('is false after a bracket that closes nothing, so the fault stays on its line', () => {
    expect(isIncompleteState({ inString: false, depth: -1 })).toBe(false);
  });
});

describe('stripLineComment', () => {
  it('drops an unquoted `;` and the rest of the line — VariantParser skips to end of line (variant_parser.cpp:214)', () => {
    expect(stripLineComment('ambient = 0.50 ; bumped from 0.40')).toBe('ambient = 0.50 ');
    expect(stripLineComment('; whole line')).toBe('');
    expect(stripLineComment('scale = Vector2(2, 2)')).toBe('scale = Vector2(2, 2)');
  });
  it('keeps a `;` inside a string, escapes included', () => {
    expect(stripLineComment('text = "a; b" ; c')).toBe('text = "a; b" ');
    expect(stripLineComment('text = "a \\" ; b"')).toBe('text = "a \\" ; b"');
  });
  it('resumes inside an open string on a continuation line', () => {
    expect(stripLineComment('second; line"', true)).toBe('second; line"');
    expect(stripLineComment('second" ; comment', true)).toBe('second" ');
  });
  it('leaves `#` alone — it opens a colour literal, not a comment (variant_parser.cpp:241)', () => {
    expect(stripLineComment('color = #ff0000')).toBe('color = #ff0000');
  });
});

describe('withoutComments', () => {
  it('drops a `;` comment from each line', () => {
    expect(withoutComments('x="a" ; one\ny=1 ; two')).toBe('x="a" \ny=1 ');
  });

  it('keeps text with no `;` as it is', () => {
    expect(withoutComments('x="a"\ny=1')).toBe('x="a"\ny=1');
  });

  it('keeps a `;` inside a string that runs over a newline', () => {
    expect(withoutComments('x="a\n;b" ; c')).toBe('x="a\n;b" ');
  });
});
