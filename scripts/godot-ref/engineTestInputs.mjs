/**
 * The files the real-Godot tests read: the modules they import, the scenes they render and the
 * resources those scenes load. The pre-push plan and CI run the tests for a change to one of them.
 */

import { existsSync, readdirSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { importClosure, readRepoFile } from '../importClosure.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { ENGINE_TEST_FILE } from './engineTools.mjs';
import { resolveProjectRoot } from './projectRoot.mjs';

const HARNESS_DIR = 'scripts/godot-ref';
/** What no test imports: the engine run's configuration, its global setup and the reader that Vite loads. */
const ENGINE_RUN_ENTRIES = [
  `${HARNESS_DIR}/vitest.config.ts`,
  `${HARNESS_DIR}/engineTestSetup.mjs`,
  `${HARNESS_DIR}/particleOrder.gd`,
  'packages/textscene-core/src/resources/projectSettingsFile.ts',
];
/** Where a test finds a scene it names without a folder: its own scenes first, then the fixtures. */
const SCENE_DIRS = [`${HARNESS_DIR}/scenes`, 'scenes/fixtures'];
/** A text resource, which can load further resources. Any other file is a leaf. */
const TEXT_RESOURCE = /\.(?:tscn|tres)$/;

/** The scene paths `src` names as string literals. */
export function sceneLiterals(src) {
  return [...src.matchAll(/['"`]([\w./-]+\.tscn)['"`]/g)].map(([, scene]) => scene);
}

/** The repository paths a scene literal can stand for. */
export function sceneCandidates(scene) {
  return scene.startsWith('scenes/') ? [scene] : SCENE_DIRS.map((dir) => `${dir}/${scene}`);
}

/**
 * The files among `scenes`, every resource they load through a `res://` path and the project file
 * of each, as repository paths. `rootOf` gives the `res://` root of a scene. `readSource` answers undefined for a path
 * that is no file, which the closure leaves out.
 */
export function resourceClosure(scenes, readSource, rootOf) {
  const seen = new Set();
  const visit = (path, root) => {
    if (seen.has(path)) return;
    const src = readSource(path);
    if (src === undefined) return;
    seen.add(path);
    if (!TEXT_RESOURCE.test(path)) return;
    for (const [, loaded] of src.matchAll(/\bpath="res:\/\/([^"]+)"/g)) visit(posix.join(root, loaded), root);
  };
  for (const scene of scenes) {
    const root = rootOf(scene);
    visit(scene, root);
    // The harness reads the project file of a rendered scene, and no scene names it.
    if (seen.has(scene)) visit(posix.join(root, 'project.godot'), root);
  }
  return seen;
}

const repoPath = (file) => relative(REPO_ROOT, file).replaceAll('\\', '/');

/**
 * Whether the removed file `path` may have been an input: a file of the harness, or a scene the
 * tests still name. A removed file is in no closure, so this errs towards a run.
 */
export function wasEngineTestInput(path, scenePaths) {
  if (path.startsWith(`${HARNESS_DIR}/`)) return !path.endsWith('.md');
  return scenePaths.has(path);
}

const CORE = 'packages/textscene-core/src/';

// The ribbon reads these registrations from TscnParser, which imports every node in the registry.
const RIBBON_PARSERS = [
  'node',
  'base/node3d',
  '3d/skeleton3d',
  '3d/skeleton/aimmodifier3d',
  '3d/skeleton/converttransformmodifier3d',
  '3d/skeleton/copytransformmodifier3d',
  '3d/skeleton/lookatmodifier3d',
  '3d/skeleton/twoboneik3d',
].map((slice) => CORE + 'nodes/' + slice + '/index.ts');

function readEngineModule(path) {
  const source = readRepoFile(path);
  if (source === undefined) return undefined;
  if (path === CORE + 'parser/TscnParser.ts') return source.replace(/^import '\.\.\/nodes\/.*$/gm, '');
  // Keep the pose interfaces, but avoid pulling in the renderer through type-only imports of the live tree.
  if (path.startsWith(CORE) && !path.startsWith(CORE + 'nodes/3d/skeleton')) {
    return source.replace(/^import type [^;]+;/gm, '');
  }
  return source;
}

/** Written only by {@link engineTestInputs}, on its first call. The tree holds still during a run. */
let inputs;

function engineTestInputs() {
  if (inputs) return inputs;
  const tests = readdirSync(join(REPO_ROOT, HARNESS_DIR))
    .filter((name) => ENGINE_TEST_FILE.test(name))
    .map((name) => `${HARNESS_DIR}/${name}`);
  const modules = importClosure([...tests, ...ENGINE_RUN_ENTRIES, ...RIBBON_PARSERS], readEngineModule);
  const fixtureModules = [...modules].filter((path) => path.includes('/testing/'));
  const scenes = [...tests, ...fixtureModules].flatMap((path) => sceneLiterals(readRepoFile(path)));
  const candidates = scenes.flatMap(sceneCandidates);
  const rootOf = (scene) => repoPath(resolveProjectRoot(join(REPO_ROOT, scene)));
  inputs = {
    files: new Set([...modules, ...resourceClosure(candidates, readRepoFile, rootOf)]),
    scenePaths: new Set(candidates),
  };
  return inputs;
}

/** Whether a change to the repository path `path` can move a real-Godot test. */
export function isEngineTestInput(path) {
  const { files, scenePaths } = engineTestInputs();
  return existsSync(join(REPO_ROOT, path)) ? files.has(path) : wasEngineTestInput(path, scenePaths);
}
