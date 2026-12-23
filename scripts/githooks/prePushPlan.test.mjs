import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { planChecks, TREE_SCANS } from './prePushPlan.mjs';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';
import { isTestSuite, readImporters } from '../sourceTree.mjs';

/** A file the real-Godot tests read, in these cases: any file of the harness folder. */
const isEngineTestInput = (path) => path.startsWith('scripts/godot-ref/');

/** A file the measured webview bundles, in these cases: any source of core but a document. */
const isBundleInput = (path) => path.startsWith('packages/textscene-core/src/') && !path.endsWith('.md');
const BUNDLE_SIZE = 'pnpm check:bundle-size:push';

const SOURCE_DECOUPLING = 'scripts/godot-source-decoupling.test.mjs';
const DEGREE_CONVERSION = 'packages/textscene-core/src/degreeConversion.test.ts';
const NOTICES = 'scripts/third-party-notices.test.mjs';

const FIXTURE_LINT = 'packages/textscene-core/src/linter/fixtureLint.test.ts';
const DOCUMENTS = 'scripts/scope-cuts/documents.test.mjs';
const ADR_NUMBERS = 'scripts/adrNumbers.test.mjs';
const TEMPLATES_WORKFLOW = 'scripts/ci/godotTemplatesWorkflow.test.mjs';
const FILE_CITES = 'scripts/deadFileCites.test.mjs';
const SOURCE_SWEEPS = 'scripts/githooks/sourceSweeps.test.mjs';

/** The scans of nearly every file, of the scenes and of the documents, which the exact plans leave out. */
const LEFT_OUT = [
  SOURCE_DECOUPLING,
  NOTICES,
  DEGREE_CONVERSION,
  FIXTURE_LINT,
  DOCUMENTS,
  ADR_NUMBERS,
  TEMPLATES_WORKFLOW,
  FILE_CITES,
  SOURCE_SWEEPS,
];
const isLeftOut = ({ tests }) => tests.some((test) => LEFT_OUT.includes(test));

const plan = (
  changed,
  deleted = [],
  isNegativeFixture = () => false,
  testsBeside = () => [],
  hasEngine = false,
  treeScans = TREE_SCANS.filter((scan) => !isLeftOut(scan))
) =>
  planChecks({
    changed,
    deleted,
    isNegativeFixture,
    testsBeside,
    isEngineTestInput,
    isBundleInput,
    hasEngine: () => hasEngine,
    treeScans,
  }).map((command) => command.join(' '));

/** The plan with every tree scan. */
const planWithEveryScan = (changed) => plan(changed, [], undefined, undefined, false, TREE_SCANS);

/** The plan on a host that has, or lacks, Godot and `xvfb-run`. */
const planOnHost = (hasEngine, changed, deleted, testsBeside) =>
  plan(changed, deleted, undefined, testsBeside, hasEngine);

/** A negative-fixture predicate over the one fixture `edge-a.tscn`, wherever it sits. */
const isEdgeA = (path) => path.split('/').at(-1) === 'edge-a.tscn';

const STATIC_GATE = [
  'pnpm format:check',
  'pnpm lint',
  'pnpm canonical --check',
  'pnpm type-check:all',
  'pnpm type-check:tests',
];

/** A push that changes the toolchain: the static checks over the repository, and the pushed comments. */
const TOOLCHAIN_GATE = [...STATIC_GATE, 'pnpm comments:check', 'pnpm exports:check'];

/** The packages whose tests project already type-checks every source file. */
const COVERED_BY_TESTS =
  '--filter !./packages/textscene-core --filter !./packages/textscene-dev-kit --filter !./apps/textscene-linter';

/** The type checks of the packages in `dirs` and of their dependents. */
const typeChecks = (...dirs) => {
  const filters = dirs.map((dir) => `--filter ...{./${dir}}`).join(' ');
  return [
    'pnpm --filter ./packages/* build',
    `pnpm ${filters} ${COVERED_BY_TESTS} type-check`,
    `pnpm ${filters} type-check:tests`,
  ];
};

const EXPORT_SCAN = 'scripts/testOnlyExports.test.mjs';
const FRAME_REACH = 'scripts/frameGarbage/frameReach.test.mjs';
const SCENE_LIST = 'scripts/visual/scenes.test.mjs';

/** The tree scan a change to a package source file outside core runs, without the repository scans. */
const SOURCE_SCANS = `pnpm exec vitest run ${FRAME_REACH}`;

/** The one vitest run of a plan, as its list of test files. */
const testRunOf = (commands) =>
  (commands.find((command) => command.startsWith('pnpm exec vitest run ')) ?? '').split(' ').slice(4);
const WEB_BUILD_TEST = 'scripts/visual/preview/webBuild.test.mjs';

const ENGINE_TESTS = 'pnpm test:godot-ref';

describe('planChecks', () => {
  it('runs the real-Godot tests last for a change to a file they read, on a host with the engine', () => {
    expect(planOnHost(true, ['scripts/godot-ref/run.mjs']).at(-1)).toBe(ENGINE_TESTS);
    expect(planOnHost(true, ['scripts/godot-ref/scenes/preview-lighting.tscn']).at(-1)).toBe(ENGINE_TESTS);
    expect(planOnHost(true, [], ['scripts/godot-ref/lavapipe.mjs'])).toEqual([ENGINE_TESTS]);
  });

  it('leaves the real-Godot tests out on a host without the engine, where they cannot run', () => {
    expect(planOnHost(false, ['scripts/godot-ref/run.mjs'])).not.toContain(ENGINE_TESTS);
  });

  it('leaves the real-Godot tests out for a change to a file they do not read (edge case)', () => {
    expect(planOnHost(true, ['scripts/godot-reference.mjs', 'scripts/visual/run.mjs'])).not.toContain(
      ENGINE_TESTS
    );
  });

  it('keeps a real-Godot test file out of the unit run, whose projects exclude it', () => {
    const engineFile = 'scripts/godot-ref/run.engine.test.mjs';
    const commands = planOnHost(true, [engineFile], [], (path) => [path]);
    expect(commands.filter((command) => command.includes('vitest run'))).toEqual([]);
    expect(commands.at(-1)).toBe(ENGINE_TESTS);
  });

  it('runs the real-Godot tests after the static checks when the toolchain changes too', () => {
    expect(planOnHost(true, ['package.json', 'scripts/godot-ref/run.mjs'])).toEqual([
      ...TOOLCHAIN_GATE,
      ENGINE_TESTS,
    ]);
  });

  it('runs the test-only export scan when a source file of core changes or goes', () => {
    expect(testRunOf(plan(['packages/textscene-core/src/r3f/ySort.ts']))).toContain(EXPORT_SCAN);
    expect(testRunOf(plan([], ['packages/textscene-core/src/r3f/ySort.tsx']))).toContain(EXPORT_SCAN);
  });

  it('runs the tree scans in the one test run, after the tests beside the changed file', () => {
    const beside = () => ['packages/textscene-core/src/r3f/ySort.test.ts'];
    const run = testRunOf(plan(['packages/textscene-core/src/r3f/ySort.ts'], [], undefined, beside));
    expect(run[0]).toBe('packages/textscene-core/src/r3f/ySort.test.ts');
    expect(run).toEqual(expect.arrayContaining([EXPORT_SCAN, FRAME_REACH]));
  });

  it('runs the per-frame reach and the source scans for a change to an app source file', () => {
    const run = testRunOf(plan(['apps/textscene-web/src/App.tsx']));
    expect(run).toEqual([FRAME_REACH]);
    expect(run).not.toContain(EXPORT_SCAN);
  });

  it('runs the scene list test for a change to a visual chapter', () => {
    expect(testRunOf(plan(['scripts/visual/scenes/lighting.mjs']))).toContain(SCENE_LIST);
  });

  it('runs the scene list test for a baseline added without a chapter change', () => {
    expect(testRunOf(plan(['scripts/visual/baselines/lighting-omni.png']))).toContain(SCENE_LIST);
  });

  it('runs the sheet scan for a change to a comparison sheet or the README', () => {
    const SHEETS = 'scripts/compare-docs/sheets.test.mjs';
    expect(testRunOf(plan(['docs/comparison/lights/comparison.md']))).toEqual([SHEETS]);
    expect(testRunOf(plan(['README.md']))).toEqual([SHEETS]);
  });

  it('runs the source decoupling scan for a change to any text file, a test or a document', () => {
    for (const path of ['scripts/bake.mjs', 'docs/adr/0001-x.md', 'apps/textscene-web/src/a.test.ts']) {
      expect(testRunOf(planWithEveryScan([path])), path).toContain(SOURCE_DECOUPLING);
    }
  });

  it.each([
    ['scenes/fixtures/edge-a.tscn', FIXTURE_LINT],
    ['scenes/fixtures/unit-a.tres', FIXTURE_LINT],
    ['scenes/fixtures/negative-fixtures.json', FIXTURE_LINT],
    ['scenes/fixtures/in-game/project.godot', FIXTURE_LINT],
    ['packages/textscene-core/src/linter/index.ts', FIXTURE_LINT],
    ['packages/textscene-core/src/linter/testing/slices.ts', SOURCE_SWEEPS],
    ['packages/textscene-dev-kit/src/repoFiles.ts', SOURCE_SWEEPS],
    ['packages/textscene-core/src/linter/settingsFamilySeam.test.ts', SOURCE_SWEEPS],
    ['scenes/fixtures/a.glb', 'packages/textscene-core/src/r3f/internal/glb-scene-root/glbHierarchy.test.ts'],
    ['scenes/fixtures/a.glb.import', 'scripts/import-sidecar-allowlist.test.mjs'],
    ['docs/adr/0001-x.md', ADR_NUMBERS],
    ['docs/adr/0001-x.md', DOCUMENTS],
    ['RELEASING.md', DOCUMENTS],
    ['.github/workflows/ci.yml', TEMPLATES_WORKFLOW],
    ['scripts/visual/baselines/a.png', 'scripts/ci/goldensComment.test.mjs'],
  ])('runs, for a change to %s, the scan %s of its tree', (path, scan) => {
    expect(testRunOf(planWithEveryScan([path]))).toContain(scan);
  });

  it('runs, for a change to a workflow, each test that reads one', () => {
    const READS_WORKFLOW =
      /\bread\w*\(\s*(?:(?:new URL|join|resolve)\(\s*)?(?:REPO_ROOT,\s*)?'[^']*\.github\/workflows['/]/;
    const tests = [...readImporters(REPO_ROOT, [`${REPO_ROOT}/scripts`])].filter(([path]) =>
      isTestSuite(path)
    );
    const readers = tests.flatMap(([path, text]) => (READS_WORKFLOW.test(text) ? [path] : []));
    expect(readers).toEqual(
      expect.arrayContaining([TEMPLATES_WORKFLOW, 'scripts/pr-state/prState.test.mjs'])
    );
    expect(testRunOf(planWithEveryScan(['.github/workflows/ci.yml']))).toEqual(
      expect.arrayContaining(readers)
    );
  });

  it('runs no document scan for a document of a package, which the scan does not read (edge case)', () => {
    expect(testRunOf(planWithEveryScan(['packages/textscene-core/README.md']))).not.toContain(DOCUMENTS);
  });

  it.each([
    'packages/textscene-core/src/shaders/shadows/positional/positionalShadow.md',
    'packages/textscene-core/src/r3f/ySort.ts',
    'packages/textscene-core/src/r3f/ySort.test.tsx',
    'scripts/sceneSettings.mjs',
    'apps/textscene-linter/bin/tscn-lint.js',
  ])('runs the scan of the file names when %s goes', (path) => {
    expect(testRunOf(plan([], [path], undefined, undefined, false, TREE_SCANS))).toContain(FILE_CITES);
  });

  it('runs the scan of the file names for a change to a guide beside its code', () => {
    expect(testRunOf(planWithEveryScan(['packages/textscene-core/src/r3f/sort.md']))).toContain(FILE_CITES);
  });

  it('runs no source decoupling scan for a deleted file, which cannot bring Godot source in', () => {
    expect(testRunOf(plan([], ['docs/gone.md'], undefined, undefined, false, TREE_SCANS))).not.toContain(
      SOURCE_DECOUPLING
    );
  });

  it('runs no source decoupling scan for a binary file, which it skips', () => {
    expect(testRunOf(planWithEveryScan(['scripts/visual/baselines/a.png']))).not.toContain(SOURCE_DECOUPLING);
  });

  it('checks degree conversions in tests and every source tree the scan reads', () => {
    for (const path of [
      'packages/textscene-core/src/r3f/internal/glb-scene-root/Component.frames.test.tsx',
      'packages/textscene-previewer/src/format.ts',
      'apps/textscene-web/src/App.tsx',
      'scripts/visual/example.mjs',
    ]) {
      expect(testRunOf(planWithEveryScan([path])), path).toContain(DEGREE_CONVERSION);
    }
    expect(testRunOf(planWithEveryScan(['packages/textscene-utils/src/example.ts']))).not.toContain(
      DEGREE_CONVERSION
    );
  });

  it('runs the notices scan for a script, a test or the notices file', () => {
    for (const path of [
      'scripts/bake.mjs',
      'packages/textscene-core/src/a.test.ts',
      'THIRD-PARTY-NOTICES.md',
    ]) {
      expect(testRunOf(planWithEveryScan([path])), path).toContain(NOTICES);
    }
  });

  it('runs no export scan for a change to a test file, which the scan skips', () => {
    expect(testRunOf(plan(['packages/textscene-core/src/a.test.ts']))).not.toContain(EXPORT_SCAN);
  });

  it.each(TREE_SCANS.flatMap(({ tests }) => tests))('names the tree scan %s, which exists', (test) => {
    expect(existsSync(`${findRepoRoot()}/${test}`)).toBe(true);
  });

  it.each(TREE_SCANS.filter(({ readsTests }) => readsTests).flatMap(({ tests }) => tests))(
    'has a row in the hook guide for %s, which a change to a test file runs too',
    (test) => {
      expect(readFileSync(`${findRepoRoot()}/githooks/README.md`, 'utf8')).toContain(`| \`${test}\` |`);
    }
  );

  it('runs no tree scan for a change outside the trees they read (edge case)', () => {
    expect(testRunOf(plan(['packages/textscene-core/README.md']))).toEqual([]);
    expect(testRunOf(plan(['scripts/x.mjs']))).toEqual([]);
  });

  it.each([
    'scripts/visual/preview/paths.mjs',
    'scripts/importClosure.mjs',
    'scripts/newestMtime.mjs',
    'scripts/repoRoot.mjs',
    'scripts/workspace.mjs',
  ])('runs the web build test for a change to %s', (path) => {
    expect(plan([path])).toContain(`pnpm exec vitest run ${WEB_BUILD_TEST}`);
  });

  it('runs the web build test once when the guard and an import both change', () => {
    const guard = 'scripts/visual/preview/webBuild.mjs';
    const changed = [guard, 'scripts/newestMtime.mjs'];
    const testsBeside = (path) => (path === guard ? [WEB_BUILD_TEST] : []);
    expect(plan(changed, [], undefined, testsBeside).at(-1)).toBe(`pnpm exec vitest run ${WEB_BUILD_TEST}`);
  });

  it('runs nothing for files no check reads', () => {
    expect(plan(['CONTRIBUTING.md', '.claude/skills/other/SKILL.md', 'docs/adr/0001-x.md'])).toEqual([]);
  });

  it('only checks the formatting of a workflow change, since CI runs the workflow', () => {
    expect(plan(['.github/workflows/release.yml'], ['.github/workflows/old.yml'])).toEqual([
      'pnpm exec prettier --cache --check .github/workflows/release.yml',
    ]);
  });

  it('compares the renderer exports with the ESLint guard when either changes', () => {
    const entry = 'packages/textscene-core/src/r3f/renderer.ts';
    const guard = 'scripts/eslintRendererEntry.test.mjs';
    expect(testRunOf(plan([entry]))).toContain(guard);
    expect(plan(['eslint.config.js'])).toEqual([...TOOLCHAIN_GATE, `pnpm exec vitest run ${guard}`]);
    expect(testRunOf(plan([entry, 'eslint.config.js']))).toContain(guard);
    expect(testRunOf(plan(['packages/textscene-core/src/r3f/ySort.ts']))).not.toContain(guard);
  });

  it('runs the static checks over the whole repository when the toolchain changes', () => {
    for (const path of [
      'package.json',
      'apps/textscene-web/package.json',
      'githooks/pre-push',
      'packages/textscene-core/tsconfig.tests.json',
      'prettier.config.mjs',
      '.prettierignore',
      'lint-staged.config.mjs',
    ]) {
      expect(plan([path])).toEqual(TOOLCHAIN_GATE);
    }
  });

  it('runs the static checks over the whole repository when the negative-fixture loader changes', () => {
    expect(plan(['scripts/githooks/negativeFixtures.mjs'])).toEqual(TOOLCHAIN_GATE);
  });

  it('runs the tests beside a toolchain change after the static checks', () => {
    const testsBeside = () => ['scripts/githooks/prePushPlan.test.mjs'];
    expect(
      plan(['githooks/pre-push', 'scripts/githooks/prePushPlan.mjs'], [], undefined, testsBeside)
    ).toEqual([...TOOLCHAIN_GATE, 'pnpm exec vitest run scripts/githooks/prePushPlan.test.mjs']);
  });

  it('type-checks and lints a TypeScript change', () => {
    expect(plan(['apps/textscene-web/src/a.ts'])).toEqual([
      ...typeChecks('apps/textscene-web'),
      'npx eslint --cache apps/textscene-web/src/a.ts',
      'pnpm exec prettier --cache --check apps/textscene-web/src/a.ts',
      'pnpm canonical --check',
      'pnpm comments:check',
      'pnpm exports:check',
      SOURCE_SCANS,
    ]);
  });

  it('runs the tests beside each changed file once', () => {
    const testsBeside = (path) => (path.endsWith('.test.mjs') ? [path] : [path.replace('.mjs', '.test.mjs')]);
    expect(plan(['scripts/x.mjs', 'scripts/x.test.mjs'], [], undefined, testsBeside)).toEqual([
      'npx eslint --cache scripts/x.mjs scripts/x.test.mjs',
      'pnpm exec prettier --cache --check scripts/x.mjs scripts/x.test.mjs',
      'pnpm canonical --check',
      'pnpm comments:check',
      'pnpm exports:check',
      'pnpm exec vitest run scripts/x.test.mjs',
    ]);
  });

  it.each([
    'apps/textscene-vscode/src/test/integration/suite/a.test.ts',
    'apps/textscene-vscode/src/test/installed/suite/a.test.ts',
  ])('leaves the extension host suite %s to CI, since vitest excludes it', (suite) => {
    expect(plan([suite], [], undefined, (path) => [path])).toEqual([
      ...typeChecks('apps/textscene-vscode'),
      `npx eslint --cache ${suite}`,
      `pnpm exec prettier --cache --check ${suite}`,
      'pnpm canonical --check',
      'pnpm comments:check',
      'pnpm exports:check',
    ]);
  });

  it('runs no tests for a stylesheet', () => {
    expect(plan(['packages/textscene-core/src/a.css'], [], undefined, () => ['never.test.ts'])).toEqual([
      'pnpm exec prettier --cache --check packages/textscene-core/src/a.css',
      BUNDLE_SIZE,
    ]);
  });

  it('lints a script change without the type checks', () => {
    expect(plan(['scripts/x.mjs'])).toEqual([
      'npx eslint --cache scripts/x.mjs',
      'pnpm exec prettier --cache --check scripts/x.mjs',
      'pnpm canonical --check',
      'pnpm comments:check',
      'pnpm exports:check',
    ]);
  });

  it('checks the comments of each pushed range, not the working tree', () => {
    const pushed = [{ bases: ['b1', 'm1'], head: 'h1' }];
    const commands = planChecks({
      changed: ['scripts/x.mjs'],
      deleted: [],
      pushed,
      isNegativeFixture: () => false,
      testsBeside: () => [],
      isEngineTestInput,
      isBundleInput,
      hasEngine: () => false,
      treeScans: [],
    }).map((command) => command.join(' '));
    expect(commands).toContain('pnpm comments:check --base b1 --base m1 --head h1');
    expect(commands).toContain('pnpm exports:check --base b1 --base m1 --head h1');
    expect(commands).not.toContain('pnpm comments:check');
  });

  it('checks the bundle size against the pushed head for a change the webview bundles', () => {
    const commands = planChecks({
      changed: ['packages/textscene-core/src/a.ts'],
      deleted: [],
      pushed: [{ bases: ['b1', 'm1'], head: 'h1' }],
      isNegativeFixture: () => false,
      testsBeside: () => [],
      isEngineTestInput,
      isBundleInput,
      hasEngine: () => false,
      treeScans: [],
    }).map((command) => command.join(' '));
    expect(commands).toContain('pnpm check:bundle-size:push --head h1');
  });

  it('checks the bundle size of the working tree for `pnpm check`', () => {
    expect(plan(['packages/textscene-core/src/a.ts'])).toContain(BUNDLE_SIZE);
  });

  it('checks the bundle size when the lockfile changes the bundled dependencies', () => {
    expect(plan(['pnpm-lock.yaml'])).toEqual([...TOOLCHAIN_GATE, BUNDLE_SIZE]);
  });

  it('leaves the bundle size out for a docs-only change', () => {
    expect(plan(['docs/guide.md'])).toEqual([]);
  });

  it('checks the golden headers when a chapter file or a fixture scene changes', () => {
    expect(plan(['scripts/visual/scenes/geometry.mjs'])).toContain('pnpm check:goldens');
    expect(plan(['scenes/fixtures/unit-box.tscn'])).toContain('pnpm check:goldens');
    expect(plan(['package.json', 'scenes/fixtures/unit-box.tscn'])).toContain('pnpm check:goldens');
  });

  it('checks the fixtures when a test they can cite goes', () => {
    expect(plan([], ['packages/textscene-core/src/a.test.ts'])).toContain('pnpm check:goldens');
    expect(plan(['packages/textscene-core/src/a.test.ts'])).not.toContain('pnpm check:goldens');
  });

  it('reads no @canonical tags for code outside the roots the list reads', () => {
    expect(plan(['tools/x.mjs'])).toEqual([
      'npx eslint --cache tools/x.mjs',
      'pnpm exec prettier --cache --check tools/x.mjs',
      'pnpm comments:check',
      'pnpm exports:check',
    ]);
  });

  it('runs only the tests type check of a package whose tests project covers its sources', () => {
    const [, sources, tests] = plan([], ['packages/textscene-core/src/gone.ts']);
    expect(sources).toContain('--filter !./packages/textscene-core');
    expect(tests).not.toContain('!./packages/textscene-core');
  });

  it('type-checks a deleted TypeScript file, since its importers break', () => {
    expect(plan([], ['apps/textscene-web/src/gone.ts'])).toEqual([
      ...typeChecks('apps/textscene-web'),
      SOURCE_SCANS,
    ]);
  });

  it('type-checks each package with a TypeScript change once', () => {
    expect(
      plan(
        [],
        ['apps/textscene-web/src/a.ts', 'apps/textscene-linter/src/b.ts', 'apps/textscene-web/src/c.tsx']
      )
    ).toEqual([...typeChecks('apps/textscene-web', 'apps/textscene-linter'), SOURCE_SCANS]);
  });

  it('type-checks the whole repository for a TypeScript file outside a package', () => {
    expect(plan([], ['tools/a.ts'])).toEqual(['pnpm type-check:all', 'pnpm type-check:tests']);
  });

  it('lints a changed scene with the built linter', () => {
    expect(plan(['scenes/fixtures/unit-a.tscn'])).toEqual([
      'pnpm build:linter',
      'pnpm lint:tscn scenes/fixtures/unit-a.tscn',
      'pnpm check:goldens',
    ]);
  });

  it('skips a negative fixture, which exists to error', () => {
    expect(plan(['scenes/fixtures/nested/edge-a.tscn'], [], isEdgeA)).toEqual([]);
  });

  it('lints the other scenes of a push that also changes a negative fixture', () => {
    expect(plan(['scenes/fixtures/edge-a.tscn', 'scenes/fixtures/unit-a.tscn'], [], isEdgeA)).toEqual([
      'pnpm build:linter',
      'pnpm lint:tscn scenes/fixtures/unit-a.tscn',
      'pnpm check:goldens',
    ]);
  });

  it('builds core before the generated-docs checks when nothing else built it', () => {
    expect(plan(['packages/textscene-core/src/nodes/3d/x/comparison.md'])).toEqual([
      'pnpm exec vitest run scripts/compare-docs/sheets.test.mjs',
      'pnpm --filter @textscene/core build',
      'pnpm docs:lint-sections --check',
      'pnpm docs:index --check',
      'pnpm docs:gallery --check',
    ]);
  });

  it('checks a vendored copy against its stamp', () => {
    expect(plan(['.claude/rules/ste-rules.md'])).toEqual(['node scripts/vendor/verktoykasse.mjs --check']);
  });
});
