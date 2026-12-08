import { describe, expect, it } from 'vitest';
import { withoutTrailing } from './withoutTrailing.js';

describe('withoutTrailing', () => {
  it('drops the trailing run of the listed characters', () => {
    expect(withoutTrailing('a/b//', '/')).toBe('a/b');
  });

  it('keeps the same characters earlier in the text', () => {
    expect(withoutTrailing('0100', '0')).toBe('01');
  });

  it('returns the text when it does not end in a listed character', () => {
    expect(withoutTrailing('abc', '0123456789')).toBe('abc');
  });

  it('returns an empty string when the whole text is listed characters', () => {
    expect(withoutTrailing('   ', ' ')).toBe('');
  });

  it('handles a long run that does not end the text in linear time', () => {
    const text = `${'/'.repeat(200_000)}x`;
    expect(withoutTrailing(text, '/')).toBe(text);
  });
});
