import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FLATTENED_CORPUS_ROOTS } from '../corpusRoots.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

// Only findScene writes these indexes, once per scenes directory for the lifetime of the CLI process.
const indices = new Map();

/** @canonical Resolve a catalog fixture id to its source scene. */
export function findScene(fixture, root = REPO_ROOT) {
  const scenesDir = join(root, 'scenes');
  const direct = join(scenesDir, fixture);
  if (existsSync(direct)) return direct;
  // A fixture project (`touch-screen-button/unit-touch-screen-button.tscn`) keeps its folder in the id.
  const inFixtures = join(scenesDir, 'fixtures', fixture);
  if (existsSync(inFixtures)) return inFixtures;
  if (fixture.includes('/')) {
    // copy-fixtures flattens these roots onto public/fixtures.
    for (const corpus of FLATTENED_CORPUS_ROOTS) {
      const inCorpus = join(scenesDir, corpus, fixture);
      if (existsSync(inCorpus)) return inCorpus;
    }
    return null;
  }

  // Only bare names can use the index because several projects have a game.tscn.
  let sceneIndex = indices.get(scenesDir);
  if (!sceneIndex) {
    sceneIndex = new Map();
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.tscn') && !sceneIndex.has(entry.name)) {
          sceneIndex.set(entry.name, full);
        }
      }
    };
    if (existsSync(scenesDir)) walk(scenesDir);
    indices.set(scenesDir, sceneIndex);
  }
  return sceneIndex.get(fixture.split('/').pop()) ?? null;
}
