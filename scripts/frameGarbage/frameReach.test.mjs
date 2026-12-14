import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadSummaries, saveSummaries, untaggedCallees } from './frameReach.mjs';
import { findRepoRoot } from '../repoRoot.mjs';

/** The untagged callees across `modules`, a map from path to text. */
function untaggedIn(modules) {
  return untaggedCallees(Object.keys(modules), (path) => modules[path] ?? null);
}

const DRAW = '/** @perFrame */\nexport function draw(set) { step(set); }';

describe('the per-frame reach across modules', () => {
  it('finds a call inside the member passed to a frame hook', () => {
    expect(
      untaggedIn({
        'src/view.ts':
          "import { update } from './update.js'; const owner = { run() { update(); } }; useFrame(owner.run);",
        'src/update.ts': 'export function update() {}',
      })
    ).toEqual(['src/update.ts:1 update, called each frame from src/view.ts']);
  });

  it('names a function of another module that a per-frame function calls', () => {
    const modules = {
      'src/draw.ts': `import { step } from './step.js';\n${DRAW}`,
      'src/step.ts': 'export function step(set) {}',
    };
    expect(untaggedIn(modules)).toEqual(['src/step.ts:1 step, called each frame from src/draw.ts']);
  });

  it('accepts the callee once it carries the tag', () => {
    const modules = {
      'src/draw.ts': `import { step } from './step.js';\n${DRAW}`,
      'src/step.ts': '/** @perFrame */\nexport const step = (set) => {};',
    };
    expect(untaggedIn(modules)).toEqual([]);
  });

  it('accepts a callee tagged @notPerFrame', () => {
    const modules = {
      'src/draw.ts': `import { step } from './step.js';\n${DRAW}`,
      'src/step.ts': '/** @notPerFrame compiles once a material */\nexport function step(set) {}',
    };
    expect(untaggedIn(modules)).toEqual([]);
  });

  it('follows a re-export to the module that declares the callee', () => {
    const modules = {
      'src/draw.ts': `import { step } from './steps/index.js';\n${DRAW}`,
      'src/steps/index.ts': "export { step } from './step.js';",
      'src/steps/step.ts': 'export function step(set) {}',
    };
    expect(untaggedIn(modules)).toEqual(['src/steps/step.ts:1 step, called each frame from src/draw.ts']);
  });

  it('names an imported function given to a draw hook', () => {
    const modules = {
      'src/make.ts':
        "import { cover } from './cover.js';\nexport function make(m) { m.onBeforeRender = cover; }",
      'src/cover.ts': 'export function cover() {}',
    };
    expect(untaggedIn(modules)).toEqual(['src/cover.ts:1 cover, called each frame from src/make.ts']);
  });

  it('leaves an import a setup function calls alone', () => {
    const modules = {
      'src/make.ts': "import { step } from './step.js';\nexport function make(set) { step(set); }",
      'src/step.ts': 'export function step(set) {}',
    };
    expect(untaggedIn(modules)).toEqual([]);
  });
});

/** The repo's source paths, less tests and declarations. */
function sourcePaths(root) {
  return execFileSync(
    'git',
    [
      'ls-files',
      'packages/*/src/**/*.ts',
      'packages/*/src/**/*.tsx',
      'apps/*/src/**/*.ts',
      'apps/*/src/**/*.tsx',
    ],
    { cwd: root, encoding: 'utf8' }
  )
    .split('\n')
    .filter((path) => path && !/\.test\.|\.testkit\.|\/testing\/|\.d\.ts$/.test(path));
}

// A cold cache parses every module, 3 s over the repo, so the walk runs in parts under one test's limit.
const PARTS = 4;

describe('the per-frame reach in the repo', () => {
  const root = findRepoRoot();
  const paths = sourcePaths(root);
  // Each run parses only the modules that changed, and the parts share what one parsed.
  const cache = join(root, 'node_modules/.cache/frame-reach/summaries.json');
  const summaries = loadSummaries(cache);
  afterAll(() => saveSummaries(cache, summaries));
  const read = (path) => {
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch {
      // A resolve tries each suffix in turn, so most reads miss.
      return null;
    }
  };

  it.each(Array.from({ length: PARTS }, (_, part) => part + 1))(
    'finds every function a per-frame function calls tagged @perFrame (part %i)',
    (part) => {
      const partPaths = paths.filter((_, index) => index % PARTS === part - 1);
      expect(untaggedCallees(partPaths, read, summaries)).toEqual([]);
    }
  );
});
