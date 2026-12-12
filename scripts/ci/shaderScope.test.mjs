import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';
import { git } from '../githooks/changes.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { changedPathsOf, isShaderOnly, isTranspilerPath, SHADER_BRANCH } from './shaderScope.mjs';

const GUIDE = 'apps/textscene-three-godot-shaders/guide/README.md';
const SHADERS = 'packages/textscene-core/src/shaders/';

describe('isShaderOnly', () => {
  it('is true for a pull request into the port branch that changes only transpiler files', () => {
    const paths = [GUIDE, 'scripts/godot-probes/run.mjs', 'scripts/godot-shader-language/run.mjs'];
    expect(isShaderOnly(paths, SHADER_BRANCH)).toBe(true);
  });

  it('names the branch the port lands on, which keeps its first name', () => {
    expect(SHADER_BRANCH).toBe('feature/shader-translator');
  });

  it('is false when one file is outside the transpiler', () => {
    expect(isShaderOnly([GUIDE, 'packages/textscene-core/src/index.ts'], SHADER_BRANCH)).toBe(false);
  });

  it.each(['language/parse.ts', 'spatial/spatialMaterial.ts', 'canvas/canvasMaterial.ts', 'index.ts'])(
    'is false for a change to the previewer draw file shaders/%s',
    (file) => {
      expect(isShaderOnly([`${SHADERS}${file}`], SHADER_BRANCH)).toBe(false);
    }
  );

  it.each([
    '.github/workflows/ci.yml',
    '.github/ci-image/Dockerfile',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    'vitest.shared.ts',
    'eslint.config.js',
  ])('is false when the pull request changes the shared input %s', (sharedInput) => {
    expect(isShaderOnly([GUIDE, sharedInput], SHADER_BRANCH)).toBe(false);
  });

  it("is false for the port branch's own pull request into main", () => {
    expect(isShaderOnly([GUIDE], 'main')).toBe(false);
  });

  it.each(['feature/other', 'feature/shader-translator-old', ''])(
    'is false for a pull request into the base %j',
    (baseRef) => {
      expect(isShaderOnly([GUIDE], baseRef)).toBe(false);
    }
  );

  it('is false for an empty diff, which is more likely a broken checkout (edge case)', () => {
    expect(isShaderOnly([], SHADER_BRANCH)).toBe(false);
  });
});

describe('isTranspilerPath', () => {
  it('is false for the fixtures that a previewer test reads', () => {
    expect(
      isTranspilerPath('packages/textscene-core/src/shaders/shaderTextRule.fixtures/textWritingNode.txt')
    ).toBe(false);
  });
});

describe('changedPathsOf', () => {
  it('reads one path per line of the diff', () => {
    expect(changedPathsOf(`${GUIDE}\nscripts/godot-probes/run.mjs\n`)).toEqual([
      GUIDE,
      'scripts/godot-probes/run.mjs',
    ]);
  });

  it('gives no path for blank output, so a failed diff runs every job', () => {
    expect(changedPathsOf('')).toEqual([]);
    expect(changedPathsOf('\n  \n')).toEqual([]);
    expect(isShaderOnly(changedPathsOf('\n'), SHADER_BRANCH)).toBe(false);
  });
});

/** The files `file` imports through a relative specifier, as repo-relative paths without extension. */
function relativeImports(file) {
  const text = readFileSync(join(REPO_ROOT, file), 'utf8');
  return [...text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((match) =>
    normalize(join(dirname(file), match[1])).replace(/\.(?:js|ts|mjs)$/, '')
  );
}

describe('the transpiler is outside every other job', () => {
  // An import of a transpiler file would let a skipped job miss a change.
  it('no file outside the transpiler imports one of its files', () => {
    const sources = git('-C', REPO_ROOT, 'ls-files', 'packages', 'apps', 'scripts')
      .split('\n')
      .filter((file) => /\.(?:ts|tsx|mjs|js)$/.test(file) && !file.includes('/dist/'));
    const importers = sources
      .filter((file) => !isTranspilerPath(file) && !/\.test\.(?:ts|tsx|mjs)$/.test(file))
      .filter((file) => relativeImports(file).some((target) => isTranspilerPath(target)));
    expect(importers).toEqual([]);
  });
});
