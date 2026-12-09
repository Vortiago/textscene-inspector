import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { coreImportsOf, exportsOf } from './coreSourceImports.mjs';
import { git } from './githooks/changes.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..');

/** No tsconfig covers a plain JavaScript module, so only this test sees its imports from core source. */
const UNCHECKED_MODULE = /\.(?:mjs|cjs|js)$/;

function uncheckedModules() {
  return git('-C', REPO_ROOT, 'ls-files', '-z')
    .split('\0')
    .filter((file) => UNCHECKED_MODULE.test(file) && !/^packages\/[^/]+\/src\//.test(file));
}

/** The core source file a specifier names, or nothing when no file exists there. */
function resolveSpecifier(importer, specifier) {
  const path = resolve(dirname(join(REPO_ROOT, importer)), specifier);
  const stem = path.replace(/\.js$/, '');
  return [path, `${stem}.ts`, `${stem}.tsx`].find((candidate) => existsSync(candidate));
}

describe('coreImportsOf', () => {
  it('reads a static import', () => {
    const text = "import { A, B as C } from '../packages/textscene-core/src/godot/x.ts';";
    expect(coreImportsOf(text)).toEqual([
      { specifier: '../packages/textscene-core/src/godot/x.ts', names: ['A', 'B'] },
    ]);
  });

  it('reads a destructured dynamic import', () => {
    const text = "const { A } = await import('../packages/textscene-core/src/godot/x.ts');";
    expect(coreImportsOf(text)[0]?.names).toEqual(['A']);
  });

  it('skips a rest element and unquotes a quoted key (edge case)', () => {
    const text = "const { 'A': a, B, ...rest } = await import('../packages/textscene-core/src/godot/x.ts');";
    expect(coreImportsOf(text)[0]?.names).toEqual(['A', 'B']);
  });

  it('reads the members of a module a dynamic import binds', () => {
    const text = "const m = await import('../packages/textscene-core/src/godot/x.ts');\nm.A(m.B);";
    expect(coreImportsOf(text)[0]?.names).toEqual(['A', 'B']);
  });

  it('skips a type-only import and a module outside core source', () => {
    const text = "import type { A } from '../packages/textscene-core/src/x.ts';\nimport { B } from 'three';";
    expect(coreImportsOf(text)).toEqual([]);
  });
});

describe('a script or page outside the type-checked packages', () => {
  it('imports only names its core source file exports', () => {
    const imports = uncheckedModules().flatMap((importer) =>
      coreImportsOf(readFileSync(join(REPO_ROOT, importer), 'utf8')).map((found) => ({
        importer,
        ...found,
        file: resolveSpecifier(importer, found.specifier),
      }))
    );
    const exports = exportsOf([...new Set(imports.flatMap(({ file }) => (file ? [file] : [])))]);
    const broken = imports.flatMap(({ importer, specifier, names, file }) => {
      if (!file) return [`${importer}: no file at ${specifier}`];
      return names
        .filter((name) => !exports.get(file)?.has(name))
        .map((name) => `${importer}: ${specifier} exports no ${name}`);
    });
    expect(broken).toEqual([]);
  }, 120_000);
});
