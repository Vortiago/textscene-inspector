import { describe, expect, it } from 'vitest';
import { casesCalling } from './exportCases.mjs';

const count = (text, name = 'mix') =>
  casesCalling('src/paint.ts', [name], [{ path: 'src/paint.test.ts', text }]).get(name);

describe('casesCalling', () => {
  it('counts each case that calls the export by its imported name', () => {
    const text = `import { mix } from './paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));
      it('refuses a string', () => expect(() => mix('a', 2)).toThrow());
      it('keeps zero', () => expect(mix(0, 0)).toBe(0));`;
    expect(count(text)).toBe(3);
  });

  it('leaves out a case that does not call the export', () => {
    const text = `import { mix, blend } from './paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));
      it('blends', () => expect(blend(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts a case that calls the export through a helper of the test file', () => {
    const text = `import { mix as combine } from './paint';
      const mixed = (a: number) => combine(a, a);
      it('doubles', () => expect(mixed(1)).toBe(2));
      test('keeps zero', () => expect(mixed(0)).toBe(0));`;
    expect(count(text)).toBe(2);
  });

  it('counts a case that reads the export through a namespace import', () => {
    const text = `import * as paints from './paint.js';
      it('mixes', () => expect(paints.mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts each row of a literal it.each table', () => {
    const text = `import { mix } from './paint';
      it.each([[1, 2], [0, 0], [-1, 1]])('mixes %i and %i', (a, b) => expect(mix(a, b)).toBe(a + b));`;
    expect(count(text)).toBe(3);
  });

  it('counts no case for a test of another module', () => {
    const text = `import { mix } from '../other/paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(0);
  });
});
