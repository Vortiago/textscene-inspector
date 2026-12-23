import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workingTreeFiles } from '../packages/textscene-dev-kit/src/repoFiles.ts';
import { REPO_ROOT } from './repoRoot.mjs';
import { isCheckedSource } from './comments/touchedFindings.mjs';
import { commentsOf, deadFileCites, namesPresentFiles } from './deadFileCites.mjs';

const FILES = ['docs/adr/0001-a.md', 'packages/core/src/shaders/key.ts', 'packages/core/src/shaders/key.md'];
const nothingIgnored = () => [];

const deadIn = (text, path = 'docs/adr/0001-a.md', ignoredOf = nothingIgnored) =>
  deadFileCites(new Map([[path, text]]), FILES, ignoredOf);

describe('deadFileCites', () => {
  it('names the document, the line and the cite of a file that is gone', () => {
    expect(deadIn('The key.\n\nThe guard is `arrivalParity.test.tsx`: one text.')).toEqual([
      'docs/adr/0001-a.md:3: arrivalParity.test.tsx',
    ]);
  });

  it.each(['`key.ts`', '`shaders/key.ts`', '`packages/core/src/shaders/key.ts:12-14`', "`key.ts`'s header"])(
    'accepts a file that is present, by its name or the end of its path: %s',
    (cite) => {
      expect(deadIn(cite)).toEqual([]);
    }
  );

  it('refuses a present name under a folder that does not hold it', () => {
    expect(deadIn('`materials/key.ts`')).toEqual(['docs/adr/0001-a.md:1: materials/key.ts']);
  });

  it.each(['v/gone.ts', 'data/gone.ts', 'docs/CLAUDE.md'])(
    'refuses a gone file whose path looks like an example or a loaded file: %s',
    (cite) => {
      expect(deadIn(`\`${cite}\``)).toEqual([`docs/adr/0001-a.md:1: ${cite}`]);
    }
  );

  it('reads a path that starts with dots from the folder of its document', () => {
    const guide = 'packages/core/src/shaders/key.md';
    expect(deadIn('`./key.ts` and `../key.ts`', guide)).toEqual([`${guide}:1: ../key.ts`]);
  });

  it('refuses a path that leaves the repository, with no question to git', () => {
    const ignoredOf = () => {
      throw new Error('expected no question');
    };
    expect(deadIn('`../../../gone.ts`', undefined, ignoredOf)).toEqual([
      'docs/adr/0001-a.md:1: ../../../gone.ts',
    ]);
  });

  it('accepts a generated file that git ignores, named from a folder above the document', () => {
    const ignoredOf = (paths) => paths.filter((path) => path === 'docs/fixtures.ts');
    expect(deadIn('`fixtures.ts`', undefined, ignoredOf)).toEqual([]);
  });

  it.each([
    '`<name>.test.ts`',
    '`Component.*.test.tsx`',
    '`WebGLPrograms.js`',
    '`material.cpp:685`',
    '`thirdparty/README.md`',
    '`vscode:src/vs/base/common/uri.ts`',
    '`.test.ts`',
    'key2.ts',
    '`a.ts`',
    '`a/b.test.ts`',
    '`packages/a/src/map.ts:67`',
    '`CLAUDE.local.md`',
  ])('leaves a pattern, an example, a file of another project and plain prose alone: %s', (text) => {
    expect(deadIn(text)).toEqual([]);
  });

  it('leaves the code of a fenced block alone, and still counts its lines', () => {
    expect(deadIn('```js\nconst file = `gone.ts`;\n```\n`gone.ts`')).toEqual([
      'docs/adr/0001-a.md:4: gone.ts',
    ]);
  });
});

describe('commentsOf', () => {
  it('keeps each comment on its line and drops the code', () => {
    const source =
      "import { a } from './a.js';\n\n/** Reads `a.ts`. */\nconst b = `gone.ts`; // As `b.ts`.\n";
    expect(commentsOf(source)).toBe('\n\n/** Reads `a.ts`. */\n// As `b.ts`.');
  });

  it('keeps the lines of a string that holds a comment marker (edge case)', () => {
    expect(commentsOf('const glsl = `\n// `;\n// The end.')).toBe('\n\n// The end.');
  });

  it('is empty for code without a comment (edge case)', () => {
    expect(commentsOf('const a = 1;\n')).toBe('');
  });
});

describe('namesPresentFiles', () => {
  it.each([
    '- Status: Superseded by ADR-0056: the gizmos follow Godot.',
    '- Status: Superseded by ADR-0037. Its premise fails.',
    '**Superseded by ADR-0037: Control nodes render natively.** This record keeps why.',
  ])('is false for a record another ADR replaces whole: %s', (status) => {
    expect(namesPresentFiles('docs/adr/0018-a.md', `# A\n\n${status}\n`)).toBe(false);
  });

  it.each([
    '- Status: Accepted',
    '- Status: Superseded by ADR-0076 for the port. The edits stay.',
    '**Superseded in part by ADR-0066: every light samples the map.**',
  ])('is true for a record that still holds, whole or in part: %s', (status) => {
    expect(namesPresentFiles('docs/adr/0055-a.md', `# A\n\n${status}\n`)).toBe(true);
  });

  it.each(['CHANGELOG.md', 'docs/webgpu-tsl-spike.md', '.claude/rules/ste-rules.md'])(
    'is false for %s, whose text is not of this tree',
    (path) => {
      expect(namesPresentFiles(path, '# A\n')).toBe(false);
    }
  );
});

describe('the repository', () => {
  const files = workingTreeFiles();
  const read = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it('names only source files and documents that exist in its documents', () => {
    const documents = files
      .filter((path) => path.endsWith('.md'))
      .map((path) => [path, read(path)])
      .filter(([path, text]) => namesPresentFiles(path, text));

    expect(deadFileCites(new Map(documents), files)).toEqual([]);
  });

  it('names only source files and documents that exist in its code comments', () => {
    const comments = files.filter(isCheckedSource).map((path) => [path, commentsOf(read(path))]);

    expect(deadFileCites(new Map(comments), files)).toEqual([]);
  });
});
