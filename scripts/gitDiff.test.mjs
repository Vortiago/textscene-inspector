import { describe, expect, it } from 'vitest';
import { addedLines, contentEdits, hunksOf } from './gitDiff.mjs';

const at = (diff) => addedLines(diff).map(({ path, line }) => `${path}:${line}`);

describe('contentEdits', () => {
  it('gives the hashes of each changed file, and reads past the counts of the same diff', () => {
    const diff =
      ':100644 100644 aa11 bb22 M\tsrc/a.ts\n:000000 100644 0000 cc33 A\ta box.png\n3\t1\tsrc/a.ts';
    expect([...contentEdits(diff)]).toEqual([
      ['src/a.ts', 'aa11..bb22'],
      ['a box.png', '0000..cc33'],
    ]);
  });

  it('gives none for a diff with no change (edge case)', () => {
    expect(contentEdits('').size).toBe(0);
  });
});

describe('hunksOf', () => {
  it('gives the place of each hunk in the new file, with its body', () => {
    const diff = [
      '+++ b/src/a.ts',
      '@@ -3 +3,2 @@',
      '-old',
      '+new',
      '+newer',
      '@@ -9,2 +10,0 @@',
      '-a',
      '-b',
    ];
    expect(hunksOf(diff.join('\n'))).toEqual([
      { path: 'src/a.ts', start: 3, count: 2, body: ['-old', '+new', '+newer'] },
      { path: 'src/a.ts', start: 10, count: 0, body: ['-a', '-b'] },
    ]);
  });

  it('gives none for a file with no hunk, such as a renamed one (edge case)', () => {
    expect(hunksOf('diff --git a/a.ts b/b.ts\nrename from a.ts\nrename to b.ts')).toEqual([]);
  });

  it('keeps the note of git on a file with no last newline out of its counts (error path)', () => {
    const note = '\\ No newline at end of file';
    const diff = [
      '+++ b/a.ts',
      '@@ -1 +1 @@',
      '-one',
      note,
      '+two',
      note,
      '+++ b/b.ts',
      '@@ -0,0 +1 @@',
      '+b',
    ];
    expect(hunksOf(diff.join('\n')).map(({ path }) => path)).toEqual(['a.ts', 'b.ts']);
    expect(at(diff.join('\n'))).toEqual(['a.ts:1', 'b.ts:1']);
  });
});

describe('addedLines', () => {
  it('reads the new line number of each added line, hunk by hunk', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -3 +3,2 @@ function f() {',
      '-old',
      '+new',
      '+newer',
      '@@ -10,2 +11 @@',
      '-gone',
      '-gone too',
      '+kept',
    ].join('\n');
    expect(at(diff)).toEqual(['src/a.ts:3', 'src/a.ts:4', 'src/a.ts:11']);
  });

  it('keeps the text of each added line', () => {
    const diff = ['+++ b/src/a.ts', '@@ -0,0 +1 @@', '+const a = 1;'].join('\n');
    expect(addedLines(diff)).toEqual([{ path: 'src/a.ts', line: 1, text: 'const a = 1;' }]);
  });

  it('reads an added line that starts with ++ as a line, not a file header', () => {
    const diff = ['+++ b/src/a.ts', '@@ -0,0 +1,2 @@', '+++ b/not-a-file', '+two'].join('\n');
    expect(at(diff)).toEqual(['src/a.ts:1', 'src/a.ts:2']);
  });

  it('reads the path of a file whose name holds a space without the tab git ends it with', () => {
    const diff = ['+++ b/src/a b.ts\t', '@@ -0,0 +1 @@', '+const a = 1;'].join('\n');
    expect(at(diff)).toEqual(['src/a b.ts:1']);
  });

  it('reads no line from a hunk that only deletes', () => {
    expect(at(['+++ b/src/a.ts', '@@ -3,2 +2,0 @@', '-old', '-older'].join('\n'))).toEqual([]);
  });

  it('unquotes a path git writes in C style', () => {
    const diff = ['+++ "b/src/a\\"b.ts"', '@@ -0,0 +1 @@', '+one'].join('\n');
    expect(at(diff)).toEqual(['src/a"b.ts:1']);
  });

  it('unquotes octal bytes and keeps an unescaped non-ASCII path', () => {
    const diff = ['+++ "b/\\303\\270 æ.ts"', '@@ -0,0 +1 @@', '+one'].join('\n');
    expect(at(diff)).toEqual(['ø æ.ts:1']);
  });

  it('reads nothing from an empty diff', () => {
    expect(addedLines('')).toEqual([]);
  });
});
