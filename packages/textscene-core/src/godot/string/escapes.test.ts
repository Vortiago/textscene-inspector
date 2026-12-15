import { describe, expect, it } from 'vitest';
import { cEscape, cUnescape } from './escapes.js';

describe('cUnescape', () => {
  it('replaces each escape pair', () => {
    expect(cUnescape('a\\tb\\n"\\"" \\\\')).toBe('a\tb\n""" \\');
  });

  it('reads a backslash before an n as a newline after a backslash, as Godot replaces `\\n` before `\\\\`', () => {
    expect(cUnescape('\\\\n')).toBe('\\\n');
  });

  it('leaves an escape it has no pair for', () => {
    expect(cUnescape('\\q')).toBe('\\q');
  });

  it('undoes cEscape for text with no backslash before a letter an escape names', () => {
    expect(cUnescape(cEscape('a\tb"c\'d'))).toBe('a\tb"c\'d');
  });
});
