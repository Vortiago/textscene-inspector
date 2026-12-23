import { describe, expect, it } from 'vitest';
import { importClosure, readRepoFile, relativeSpecifiers } from './importClosure.mjs';

describe('relativeSpecifiers', () => {
  it('reads an import and a re-export, and leaves a package out', () => {
    const src = `import { a } from './a.mjs';\nexport { b } from "../b/b.mjs";\nimport { PNG } from 'pngjs';`;
    expect(relativeSpecifiers(src)).toEqual(['./a.mjs', '../b/b.mjs']);
  });

  it('reads an import for its side effect and a dynamic import (edge case)', () => {
    const src = `import './register.mjs';\nconst late = await import('../late/late.mjs');`;
    expect(relativeSpecifiers(src)).toEqual(['./register.mjs', '../late/late.mjs']);
  });
});

describe('importClosure', () => {
  const sources = {
    'scripts/godot-ref/run.engine.test.mjs': `import { r } from './run.mjs';\nimport { m } from '../../core/math.ts';`,
    'scripts/godot-ref/run.mjs': `import { c } from '../visual/contract.mjs';\nimport { r } from './run.mjs';`,
    'scripts/visual/contract.mjs': `import { gone } from './gone.js';\nimport shared from '../vitest.shared';`,
    'scripts/vitest.shared.ts': '',
    'core/math.ts': `import { v } from './vector.js';`,
    'core/vector.ts': '',
    'scripts/godot-ref/diff.mjs': '',
  };
  const closure = importClosure(['scripts/godot-ref/run.engine.test.mjs'], (path) => sources[path]);

  it('follows relative imports from the entry, through a cycle', () => {
    expect([...closure].sort()).toEqual([
      'core/math.ts',
      'core/vector.ts',
      'scripts/godot-ref/run.engine.test.mjs',
      'scripts/godot-ref/run.mjs',
      'scripts/visual/contract.mjs',
      'scripts/vitest.shared.ts',
    ]);
  });

  it('takes the TypeScript module a .js specifier stands for', () => {
    expect(closure.has('core/vector.ts')).toBe(true);
    expect(closure.has('core/vector.js')).toBe(false);
  });

  it('leaves out a specifier that names no file (edge case)', () => {
    expect(closure.has('scripts/visual/gone.js')).toBe(false);
  });
});

describe('readRepoFile', () => {
  it('reads a file, and answers undefined for a folder and for a path that is no file', () => {
    expect(readRepoFile('pnpm-workspace.yaml')).toContain('packages:');
    expect(readRepoFile('scripts')).toBeUndefined();
    expect(readRepoFile('scripts/gone.mjs')).toBeUndefined();
  });
});
