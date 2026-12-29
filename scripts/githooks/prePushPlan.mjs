import { ENGINE_TEST_FILE } from '../godot-ref/engineTools.mjs';
import { importClosure } from '../importClosure.mjs';

/**
 * A file whose change can break any static check, so the push runs them over the whole
 * repository. A workflow file is not one: locally only the format check reads it, and CI runs it
 * on the pull request. The negative-fixture loader is one: both hooks read it to decide which
 * scenes they skip.
 */
const TOOLCHAIN =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|eslint\.config\.js|prettier\.config\.mjs|\.prettierignore|lint-staged\.config\.mjs|vitest\.(?:config|shared)\.ts|githooks\/.*|scripts\/githooks\/negativeFixtures\.mjs)$|(?:^|\/)(?:package\.json|tsconfig[^/]*\.json|vitest\.config\.ts)$/;

const TYPED = /\.(?:ts|tsx)$/;
/** The workspace package a path sits in, from the `packages` globs of `pnpm-workspace.yaml`. */
const WORKSPACE_PACKAGE = /^(?:packages|apps)\/[^/]+(?=\/)/;
const TEST = /\.test\.[cm]?[jt]sx?$/;
const TESTABLE = /\.(?:ts|tsx|js|mjs|cjs)$/;
const LINTED_CODE = /\.(?:ts|tsx|js|mjs|cjs)$/;
/** What Prettier formats here. Markdown is not: `.prettierignore` leaves it to the STE rules. */
const FORMATTED = /\.(?:ts|tsx|js|mjs|cjs|css|json|ya?ml|html)$/;
const SCENE = /\.(?:tscn|tres)$/;
/** The roots `pnpm canonical` reads its `@canonical` tags from. */
const CANONICAL_ROOT = /^(?:(?:packages|apps)\/[^/]+\/src|scripts)\//;
/** Markdown that the generated-docs checks read or write. */
const GENERATED_DOCS_INPUT = /(?:^|\/)comparison\.md$|^docs\/comparison\//;
const VENDORED = /^\.claude\/(?:skills\/conventional-commits\/|rules\/|agents\/ste-review\.md$)/;
/**
 * The mocha suites that run inside a VS Code window. Vitest excludes them and finds no test file
 * in them, which fails the run. CI runs them in its integration and installed-package jobs.
 */
const EXTENSION_HOST_SUITE = /^apps\/textscene-vscode\/src\/test\//;

/** A deleted importer outside core changes no core file, so CI runs the export scan for it first. */
const CORE_SOURCE = /^packages\/textscene-core\/src\/.*\.tsx?$/;
const PACKAGE_SOURCE = /^(?:packages|apps)\/[^/]+\/src\/.*\.(?:ts|tsx|js|mjs)$/;
/** What the notices scan walks: the code under `packages`, `apps` and `scripts`, and the notices file. */
const NOTICES_INPUT = /^THIRD-PARTY-NOTICES\.md$|^(?:packages|apps|scripts)\/.*\.(?:ts|tsx|js|mjs)$/;
/** The binary payloads `godot-source-decoupling.test.mjs` skips; it reads every other tracked file. */
const DECOUPLING_INPUT =
  /^(?!.*\.(?:png|jpe?g|gif|webp|ico|svg|glb|gltf|bin|ttf|woff2?|mp3|ogg|wav|zip|vsix|pdf)$)/i;
const SHEETS_INPUT = new RegExp(`${GENERATED_DOCS_INPUT.source}|^README\\.md$|${CORE_SOURCE.source}`);

/** The scenes and what lints or parses them, for the tests that run over every stored scene. */
const SCENE_CORPUS_INPUT = new RegExp(
  `^scenes/(?:.*\\.(?:tscn|tres)|.*/project\\.godot|fixtures/negative-fixtures\\.json)$|${CORE_SOURCE.source}`
);
/** The code whose helpers and tests `sourceSweeps.test.mjs` reads. */
const SWEEP_HELPERS = /^(?:packages\/textscene-(?:core|dev-kit)\/src|scripts)\/.*\.(?:tsx?|mjs)$/;
const DOCUMENT = /^(?:docs\/.*|[^/]+)\.md$/;
/** Every document and code file: each can cite a file, and each can be the file that another cites. */
const CITE_INPUT = /\.(?:md|[cm]?js|[jt]sx?)$/;

/** The scans of a tree `readSourceSweeps` cannot tell. `readsTests`: a change to a test file picks it too. */
export const TREE_SCANS = [
  {
    reads: CORE_SOURCE,
    tests: [
      'scripts/testOnlyExports.test.mjs',
      'scripts/livePatchReaders.test.mjs',
      'packages/textscene-core/src/linter/propertyGrammarParity.test.ts',
      'packages/textscene-core/src/r3f/materialFactoryConformance.test.ts',
      'packages/textscene-core/src/r3f/sharedTextureCoverage.test.ts',
      'packages/textscene-core/src/r3f/canvasItemTexture.conformance.test.ts',
      'packages/textscene-core/src/r3f/nodes/drawless.render-contract.test.tsx',
    ],
  },
  { reads: SHEETS_INPUT, tests: ['scripts/compare-docs/sheets.test.mjs'] },
  { reads: PACKAGE_SOURCE, tests: ['scripts/frameGarbage/frameReach.test.mjs'] },
  // A deleted file cannot bring Godot's source in, so only a changed file picks this scan.
  {
    reads: DECOUPLING_INPUT,
    readsTests: true,
    skipsDeleted: true,
    tests: ['scripts/godot-source-decoupling.test.mjs'],
  },
  {
    reads: /^(?:(?:packages\/textscene-(?:core|previewer)|apps\/[^/]+)\/src|scripts)\/.*\.(?:tsx?|m?js)$/,
    readsTests: true,
    tests: ['packages/textscene-core/src/degreeConversion.test.ts'],
  },
  { reads: NOTICES_INPUT, readsTests: true, tests: ['scripts/third-party-notices.test.mjs'] },
  {
    reads: /^scripts\/visual\/(?:scenes|baselines)\//,
    tests: ['scripts/visual/scenes.test.mjs', 'scripts/ci/goldensComment.test.mjs'],
  },
  {
    reads: SCENE_CORPUS_INPUT,
    tests: [
      'packages/textscene-core/src/linter/fixtureLint.test.ts',
      'packages/textscene-core/src/parser/sceneTreeBuilder.corpus.integration.test.ts',
      'packages/textscene-core/src/r3f/canvasItemPass/paintEquality.test.tsx',
    ],
  },
  {
    reads: /^scenes\/fixtures\/.*\.glb$/,
    tests: ['packages/textscene-core/src/r3f/internal/glb-scene-root/glbHierarchy.test.ts'],
  },
  { reads: /^scenes\/.*\.import$/, tests: ['scripts/import-sidecar-allowlist.test.mjs'] },
  { reads: /^docs\/adr\//, tests: ['scripts/adrNumbers.test.mjs'] },
  { reads: DOCUMENT, tests: ['scripts/scope-cuts/documents.test.mjs'] },
  { reads: CITE_INPUT, readsTests: true, tests: ['scripts/deadFileCites.test.mjs'] },
  {
    reads: /^\.github\/workflows\//,
    tests: [
      'scripts/ci/claudeReview.test.mjs',
      'scripts/ci/docScope.test.mjs',
      'scripts/ci/godotTemplatesWorkflow.test.mjs',
      'scripts/ci/goldensComment.test.mjs',
      'scripts/ci/labelerWorkflow.test.mjs',
      'scripts/ci/vscodeWorkflow.test.mjs',
      'scripts/e2e/gateScenarios.test.mjs',
      'scripts/pr-state/prState.test.mjs',
      'scripts/review-local/reviewSession.test.mjs',
      'scripts/visual/shards/goldenShards.test.mjs',
    ],
  },
  { reads: SWEEP_HELPERS, readsTests: true, tests: ['scripts/githooks/sourceSweeps.test.mjs'] },
];

/** The tree scans of `scans` that read any of `paths`. */
const treeScansOf = (scans, changed, all) =>
  scans.flatMap(({ reads, readsTests, skipsDeleted, tests }) =>
    (skipsDeleted ? changed : all).some((path) => (readsTests || !TEST.test(path)) && reads.test(path))
      ? tests
      : []
  );

const WEB_BUILD_MODULES = importClosure(['scripts/visual/preview/webBuild.mjs']);

/** Takes about 6 minutes on 4 cores, so it runs last and only for a change it can catch. */
const ENGINE_TESTS = ['pnpm', 'test:godot-ref'];

/**
 * The type checks of every package. `type-check:all` builds the packages, which
 * `type-check:tests` and the docs checks read.
 */
const REPOSITORY_TYPE_CHECKS = [
  ['pnpm', 'type-check:all'],
  ['pnpm', 'type-check:tests'],
];

/** The repository-wide static checks, in the order of the CI `static` job: fastest first. */
export const STATIC_GATE = [
  ['pnpm', 'format:check'],
  ['pnpm', 'lint'],
  ['pnpm', 'canonical', '--check'],
  ...REPOSITORY_TYPE_CHECKS,
];

/** Not in `STATIC_GATE`, which runs with no base too. A push checks its commits, not the working tree. */
function changeChecks(pushed) {
  return ['comments:check', 'exports:check'].flatMap((check) => {
    if (pushed === undefined) return [['pnpm', check]];
    return pushed.map(({ bases, head }) => [
      'pnpm',
      check,
      ...bases.flatMap((base) => ['--base', base]),
      '--head',
      head,
    ]);
  });
}

/** A lockfile change can swap a dependency the webview bundles. */
const LOCKFILE = 'pnpm-lock.yaml';

/** Before the push, not one CI run after it: a size failure costs about 10 seconds here. */
function bundleSizeChecks(all, pushed, isBundleInput) {
  if (!all.some((path) => path === LOCKFILE || isBundleInput(path))) return [];
  if (pushed === undefined) return [['pnpm', 'check:bundle-size:push']];
  return pushed.map(({ head }) => ['pnpm', 'check:bundle-size:push', '--head', head]);
}

/** A chapter registers a golden and a fixture holds its header: `check:goldens` reads both. */
const GOLDEN_INPUT = /^scripts\/visual\/scenes\/[^/]+\.mjs$|^scenes\/fixtures\/.+\.tscn$/;

export function isGoldenInput(path, isNegativeFixture) {
  return GOLDEN_INPUT.test(path) && !isNegativeFixture(path);
}

/**
 * The packages whose `type-check:tests` project holds every file of their `type-check` project,
 * with options no looser, so the push runs only the tests one. CI runs both. The web previewer is
 * not one: its tests project widens `rootDir`. The extension is not one: its unit-tests project
 * leaves out `src/test/`.
 */
const TESTS_PROJECT_COVERS_SOURCES = [
  'packages/textscene-core',
  'packages/textscene-dev-kit',
  'apps/textscene-linter',
];

/**
 * The type checks for the typed files `typed`: those of each package that holds one, and of every
 * package that depends on it. A typed file outside a package type-checks the whole repository.
 * The packages build first, because each dependent reads the declarations a build emits.
 */
function typeChecksFor(typed) {
  const packageDirs = typed.map((path) => WORKSPACE_PACKAGE.exec(path)?.[0]);
  if (packageDirs.includes(undefined)) return REPOSITORY_TYPE_CHECKS;
  const filters = [...new Set(packageDirs)].flatMap((dir) => ['--filter', `...{./${dir}}`]);
  const coveredByTests = TESTS_PROJECT_COVERS_SOURCES.flatMap((dir) => ['--filter', `!./${dir}`]);
  return [
    ['pnpm', '--filter', './packages/*', 'build'],
    ['pnpm', ...filters, ...coveredByTests, 'type-check'],
    ['pnpm', ...filters, 'type-check:tests'],
  ];
}

/**
 * The argv of each check a push needs, in order. An empty list means the push needs no check.
 *
 * @param changed the paths the push changes that still exist
 * @param deleted the paths the push deletes
 * @param pushed the `{ bases, head }` of each pushed ref, or undefined for `pnpm check`'s working tree
 * @param isNegativeFixture tells a scene that exists to error, which the plan does not lint
 * @param testsBeside gives the test files beside a changed file, which the plan runs
 * @param isEngineTestInput tells a file the real-Godot tests read
 * @param isBundleInput tells a file the measured webview bundles
 * @param hasEngine tells whether this host can run them
 * @param treeScans the tree scans to pick from, rows of the shape of `TREE_SCANS`
 */
export function planChecks({
  changed,
  deleted,
  pushed,
  isNegativeFixture,
  testsBeside,
  isEngineTestInput,
  isBundleInput,
  hasEngine,
  treeScans,
}) {
  const all = [...changed, ...deleted];
  const besideChanged = changed.filter((path) => TESTABLE.test(path)).flatMap(testsBeside);
  const rendererEntryTest =
    all.includes('packages/textscene-core/src/r3f/renderer.ts') || all.includes('eslint.config.js')
      ? ['scripts/eslintRendererEntry.test.mjs']
      : [];
  const webBuildTest = all.some((path) => WEB_BUILD_MODULES.has(path))
    ? ['scripts/visual/preview/webBuild.test.mjs']
    : [];
  const tests = [
    ...new Set([
      ...besideChanged,
      ...treeScansOf(treeScans, changed, all),
      ...rendererEntryTest,
      ...webBuildTest,
    ]),
  ].filter((path) => !EXTENSION_HOST_SUITE.test(path) && !ENGINE_TEST_FILE.test(path));
  const runTests = tests.length > 0 ? [['pnpm', 'exec', 'vitest', 'run', ...tests]] : [];
  const engineTests = all.some(isEngineTestInput) && hasEngine() ? [ENGINE_TESTS] : [];
  const bundleSize = bundleSizeChecks(all, pushed, isBundleInput);
  const needsGoldenCheck =
    changed.some((path) => isGoldenInput(path, isNegativeFixture)) || deleted.some((path) => TEST.test(path));
  const goldens = needsGoldenCheck ? [['pnpm', 'check:goldens']] : [];
  if (all.some((path) => TOOLCHAIN.test(path))) {
    return [...STATIC_GATE, ...changeChecks(pushed), ...runTests, ...goldens, ...bundleSize, ...engineTests];
  }

  const plan = [];
  // The type checks build the packages first, which the generated-docs checks also need.
  const typed = all.filter((path) => TYPED.test(path));
  const typeChecks = typed.length > 0;
  if (typeChecks) plan.push(...typeChecksFor(typed));
  const linted = changed.filter((path) => LINTED_CODE.test(path));
  if (linted.length > 0) plan.push(['npx', 'eslint', '--cache', ...linted]);
  const formatted = changed.filter((path) => FORMATTED.test(path));
  if (formatted.length > 0) plan.push(['pnpm', 'exec', 'prettier', '--cache', '--check', ...formatted]);
  if (linted.some((path) => CANONICAL_ROOT.test(path))) plan.push(['pnpm', 'canonical', '--check']);
  if (linted.length > 0) plan.push(...changeChecks(pushed));
  plan.push(...runTests);

  const scenes = changed.filter((path) => SCENE.test(path) && !isNegativeFixture(path));
  if (scenes.length > 0) plan.push(['pnpm', 'build:linter'], ['pnpm', 'lint:tscn', ...scenes]);

  if (all.some((path) => GENERATED_DOCS_INPUT.test(path))) {
    if (!typeChecks) plan.push(['pnpm', '--filter', '@textscene/core', 'build']);
    plan.push(
      ['pnpm', 'docs:lint-sections', '--check'],
      ['pnpm', 'docs:index', '--check'],
      ['pnpm', 'docs:gallery', '--check']
    );
  }
  if (all.some((path) => VENDORED.test(path))) {
    plan.push(['node', 'scripts/vendor/verktoykasse.mjs', '--check']);
  }
  plan.push(...goldens, ...bundleSize, ...engineTests);
  return plan;
}
