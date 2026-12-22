#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { git, mergeBaseWithMain, readAt, treeHolds } from '../githooks/changes.mjs';
import { changedEntries } from '../gitNameStatus.mjs';
import { testsBeside } from '../githooks/colocatedTests.mjs';
import { canonicalEntries } from '../canonical/canonicalTags.mjs';
import { isTestFile, readImporters } from '../sourceTree.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { isGenerated } from '../comments/touchedFindings.mjs';
import { workspacePackages } from '../workspace.mjs';
import { WORKSPACE_RENDERER_ALIAS } from '../workspaceRenderer.mjs';
import { callableExports } from './callableExports.mjs';
import { countCases } from './caseCounts/countCases.mjs';
import { EXPORTS_TESTED_ELSEWHERE } from './exportsTestedElsewhere.mjs';
import { functionShapes } from './functionShapes.mjs';
import { importerFolders } from './importerFolders.mjs';

const USAGE = `pnpm exports:check [--base <rev>]... [--head <rev>]
  --base <rev>  check the exports added since <rev>, default the merge base with origin/main;
                given more than once, only the exports every base lacks
  --head <rev>  check the commits up to <rev>, not the working tree`;

/** The package sources a test sits beside; the extension host's mocha suites under `src/test/` are tests. */
const PACKAGE_SOURCE = /^(?:packages|apps)\/[^/]+\/src\/(?!test\/).*\.(?:ts|tsx|js|mjs)$/;

/** The roots `pnpm canonical` reads its `@canonical` tags from. */
const CANONICAL_SOURCE = /^(?:(?:packages|apps)\/[^/]+\/src|scripts)\/.*\.(?:ts|tsx|js|mjs)$/;

const isShareable = (path) => CANONICAL_SOURCE.test(path) && !path.endsWith('.d.ts') && !isTestFile(path);
const isChecked = (path) => PACKAGE_SOURCE.test(path) && isShareable(path);

/** A helper is a camelCase function: a component or a class is shared by design. */
const HELPER_NAME = /^[a-z]/;
/** A default export has no name to read as camelCase: each importer names it as it likes. */
const isHelper = (name) => name !== 'default' && HELPER_NAME.test(name);

/** A happy, an error and an edge case, as AGENTS.md asks of each public method. */
const CASES_PER_EXPORT = 3;

/** A shared helper is one that files in at least this many folders import. */
const SHARED_FOLDERS = 2;

const lines = (text) => text.split('\n').filter(Boolean);

/** The working tree since `bases`, untracked files included: what `pnpm check` checks. */
function workingTree(bases) {
  const untracked = lines(git('ls-files', '--others', '--exclude-standard'));
  const diffed = bases.flatMap((base) => lines(git('diff', '--name-only', '--diff-filter=AMR', base)));
  return {
    paths: [...new Set([...diffed, ...untracked])],
    renames: bases.map((base) => renamesSince(base)),
    read: (path) => readFileSync(join(REPO_ROOT, path), 'utf8'),
    siblings: (dir) => readdirSync(join(REPO_ROOT, dir)),
  };
}

/** The commits from `bases` to `head`: what a push carries. */
function commits(bases, head) {
  const diffed = bases.flatMap((base) => lines(git('diff', '--name-only', '--diff-filter=AMR', base, head)));
  return {
    paths: [...new Set(diffed)],
    renames: bases.map((base) => renamesSince(base, head)),
    read: (path) => git('show', `${head}:${path}`),
    siblings: (dir) => lines(git('ls-tree', '--name-only', `${head}:${dir}`)),
  };
}

/** Each path the diff from `base` renames, by its new path to its old: a moved file keeps its exports. */
function renamesSince(base, ...head) {
  const renames = changedEntries(
    git('diff', '--name-status', '--find-renames', '--diff-filter=R', base, ...head)
  );
  return new Map(renames.map(({ path, from }) => [path, from]));
}

/** Each shareable changed file with its text and its text at each base, each read once. */
function changedFiles({ paths, renames, read }, bases) {
  return paths.filter(isShareable).flatMap((path) => {
    const text = read(path);
    if (isGenerated(text)) return [];
    const baseTexts = bases.map((base, index) => readAt(base, renames[index].get(path) ?? path));
    return [{ path, text, baseTexts }];
  });
}

/** The names `namesOf` gives the head that it gives no base: a file new to a base lacks every name. */
function newInEveryBase({ path, text, baseTexts }, namesOf) {
  const before = baseTexts.map((baseText) =>
    baseText === undefined ? new Set() : new Set(namesOf(path, baseText))
  );
  return [...namesOf(path, text)].filter((name) => before.every((names) => !names.has(name)));
}

const addedOf = (file) => newInEveryBase(file, callableExports);

/** The modules that add an export, each with the names it adds and the tests beside it. */
function modulesToCount(files, siblings) {
  const testedElsewhere = new Set(EXPORTS_TESTED_ELSEWHERE);
  return files
    .filter(({ path }) => isChecked(path))
    .map((file) => ({
      path: file.path,
      names: addedOf(file).filter((name) => !testedElsewhere.has(`${file.path}#${name}`)),
      tests: testsBeside(file.path, siblings(posix.dirname(file.path))),
    }))
    .filter(({ names }) => names.length > 0);
}

const packageOf = (path) => path.split('/').slice(0, 2).join('/');

function callersFound(tests, count) {
  if (tests.length === 0) return 'no test beside it';
  return count === 1 ? '1 test case beside it that calls it' : `${count} test cases beside it that call it`;
}

const thinFinding = ({ path, tests }, name, count) =>
  `${path}: export \`${name}\` has ${callersFound(tests, count)}, expected at least ${CASES_PER_EXPORT} cases: ` +
  'a happy, an error and an edge case';

/** Runs the tests beside each added export, package by package, and finds the exports too few cases call. */
async function thinlyTestedFindings(files, { siblings }) {
  const modules = modulesToCount(files, siblings);
  const byPackage = Map.groupBy(modules, ({ path }) => packageOf(path));
  const findings = [];
  for (const [root, inPackage] of byPackage) {
    const tested = inPackage.filter(({ tests }) => tests.length > 0);
    const { counts, notRun } = await countCases(join(REPO_ROOT, root), tested, { base: REPO_ROOT });
    findings.push(...notRun.map((test) => `${relative(REPO_ROOT, test)}: no case of the test file ran`));
    for (const module of inPackage)
      for (const name of module.names) {
        const count = counts.get(`${module.path}#${name}`) ?? 0;
        if (count < CASES_PER_EXPORT) findings.push(thinFinding(module, name, count));
      }
  }
  return findings;
}

/** Each package specifier to the source file its `@textscene/source` condition names, from the repo root. */
function packageEntries() {
  const entries = new Map();
  for (const dir of workspacePackages()) {
    const { name, exports } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    for (const [subpath, conditions] of Object.entries(exports ?? {})) {
      const source = conditions?.['@textscene/source'];
      if (source)
        entries.set(
          posix.join(name, subpath),
          posix.join(relative(REPO_ROOT, dir).split(sep).join(posix.sep), source)
        );
    }
  }
  // `@textscene/renderer` has no source condition: the builds and Vitest read its source by this alias.
  for (const [specifier, path] of Object.entries(WORKSPACE_RENDERER_ALIAS)) {
    entries.set(specifier, relative(REPO_ROOT, path).split(sep).join(posix.sep));
  }
  return entries;
}

/** The production sources on disk, which hold the head only where `treeHolds` says so. */
function productionSources() {
  const roots = [...workspacePackages().map((dir) => join(dir, 'src')), join(REPO_ROOT, 'scripts')];
  const files = readImporters(
    REPO_ROOT,
    roots.filter((root) => existsSync(root))
  );
  return new Map([...files].filter(([path]) => !isTestFile(path)));
}

function untaggedSharedFindings(files, sources) {
  return files.flatMap((file) => {
    const tagged = new Set(canonicalEntries(file.text, file.path).map((entry) => entry.name));
    const helpers = addedOf(file).filter((name) => isHelper(name) && !tagged.has(name));
    if (helpers.length === 0) return [];
    const foldersOf = sources.importerFolders();
    return helpers.flatMap((name) => {
      const folders = foldersOf(file.path, name);
      if (folders.size < SHARED_FOLDERS) return [];
      const where = [...folders].join(', ');
      return [
        `${file.path}: \`${name}\` is imported in ${where}, so its doc comment needs a \`@canonical <job>\` tag`,
      ];
    });
  });
}

/** Each `@canonical` helper by the shape of its function, which a renamed copy shares. */
function canonicalShapes(files) {
  const shapes = new Map();
  for (const [path, text] of files) {
    const entries = canonicalEntries(text, path);
    if (entries.length === 0) continue;
    const functions = functionShapes(path, text);
    for (const { name } of entries)
      if (functions.has(name)) shapes.set(functions.get(name), `${path}#${name}`);
  }
  return shapes;
}

function copyFindings(files, sources) {
  return files.flatMap((file) => {
    const shapes = functionShapes(file.path, file.text);
    const added = newInEveryBase(file, (path, text) => functionShapes(path, text).keys());
    if (added.length === 0) return [];
    const canonical = sources.canonicalShapes();
    return added.flatMap((name) => {
      const original = canonical.get(shapes.get(name));
      if (!original || original === `${file.path}#${name}`) return [];
      return [`${file.path}: \`${name}\` copies the canonical helper ${original}: use it`];
    });
  });
}

/** The repository-wide reads, made once and only for a change that needs them. */
function lazySources() {
  let files;
  let folders;
  let shapes;
  const read = () => (files ??= productionSources());
  return {
    importerFolders: () => (folders ??= importerFolders(read(), packageEntries())),
    canonicalShapes: () => (shapes ??= canonicalShapes(read())),
  };
}

async function check(bases, head) {
  const changes = head === undefined ? workingTree(bases) : commits(bases, head);
  // The rules run the tests and read the sources on disk, which hold no other commit.
  if (head !== undefined && !treeHolds(head)) {
    console.log(`exports:check: the working tree does not hold ${head}, so CI checks its exports.`);
    return 0;
  }
  const files = changedFiles(changes, bases);
  const sources = lazySources();
  const findings = [
    ...(await thinlyTestedFindings(files, changes)),
    ...untaggedSharedFindings(files, sources),
    ...copyFindings(files, sources),
  ];
  for (const finding of findings) console.log(finding);
  if (findings.length === 0) {
    console.log('exports:check: every export the change adds keeps the rules.');
    return 0;
  }
  console.log(
    `exports:check: ${findings.length} findings. See AGENTS.md "Write a happy, an error and an edge test"` +
      ' and "One canonical helper for each job". An export a package test covers through its entry point' +
      ' goes in scripts/exports/exportsTestedElsewhere.mjs with its reason.'
  );
  return 1;
}

function readOptions() {
  try {
    return parseArgs({
      options: {
        base: { type: 'string', multiple: true },
        head: { type: 'string' },
        help: { type: 'boolean' },
      },
    }).values;
  } catch (error) {
    console.error(`exports:check: ${error.message}\n${USAGE}`);
    process.exit(2);
  }
}

const options = readOptions();
if (options.help) {
  console.log(USAGE);
} else {
  const bases = options.base ?? [mergeBaseWithMain('HEAD')].filter(Boolean);
  if (bases.length === 0) {
    console.error(`exports:check: no origin/main in this clone, so pass --base.\n${USAGE}`);
    process.exitCode = 2;
  } else {
    process.exitCode = await check(bases, options.head);
  }
}
