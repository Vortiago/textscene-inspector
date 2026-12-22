import { describe, expect, it } from 'vitest';
import { rstrip } from './rstrip.js';

describe('rstrip', () => {
  it('drops the trailing run of the listed characters', () => {
    expect(rstrip('a/b//', '/')).toBe('a/b');
  });

  it('keeps the same characters earlier in the text', () => {
    expect(rstrip('0100', '0')).toBe('01');
  });

  it('returns an empty string when the whole text is listed characters', () => {
    expect(rstrip('   ', ' ')).toBe('');
  });

  it('drops a trailing character outside the basic plane', () => {
    expect(rstrip('a😀', '😀')).toBe('a');
  });

  it('keeps a character that shares its low surrogate with a listed one', () => {
    expect(rstrip('a🐀', '𝐀')).toBe('a🐀');
  });

  it('keeps a lone surrogate that is half of a listed character', () => {
    expect(rstrip('a\ude00', '😀')).toBe('a\ude00');
  });

  it('takes linear time on a long run that does not end the text', () => {
    const text = `${'/'.repeat(200_000)}x`;
    expect(rstrip(text, '/')).toBe(text);
  });
});
