import { describe, expect, it } from 'vitest';
import { changedEntries } from './gitNameStatus.mjs';

describe('changedEntries', () => {
  it('names each entry added, changed or removed', () => {
    expect(changedEntries('A\tsrc/new.ts\nM\tREADME.md\nD\tsrc/old.ts')).toEqual([
      { change: 'added', path: 'src/new.ts' },
      { change: 'changed', path: 'README.md' },
      { change: 'removed', path: 'src/old.ts' },
    ]);
  });

  it('reads a type change as changed (edge case)', () => {
    expect(changedEntries('T\tscripts/link.mjs')).toEqual([{ change: 'changed', path: 'scripts/link.mjs' }]);
  });

  it('reads a rename as a change of its new path, from its old one (edge case)', () => {
    expect(changedEntries('R087\tsrc/old.ts\tsrc/new.ts')).toEqual([
      { change: 'changed', path: 'src/new.ts', from: 'src/old.ts' },
    ]);
  });

  it('gives no entry for empty output (edge case)', () => {
    expect(changedEntries('')).toEqual([]);
  });
});
