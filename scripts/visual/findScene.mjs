import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FLATTENED_CORPUS_ROOTS } from '../corpusRoots.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';

const SCENES_DIR = join(REPO_ROOT, 'scenes');
let sceneIndex = null;

/** @canonical Resolve a catalog fixture id to its source scene. */
export function findScene(fixture) {
  const direct = join(SCENES_DIR, fixture);
  if (existsSync(direct)) return direct;
  // A fixture project (`touch-screen-button/unit-touch-screen-button.tscn`) keeps its folder in the id.
  const inFixtures = join(SCENES_DIR, 'fixtures', fixture);
  if (existsSync(inFixtures)) return inFixtures;
  if (fixture.includes('/')) {
    // copy-fixtures flattens these roots onto public/fixtures.
    for (const root of FLATTENED_CORPUS_ROOTS) {
      const inCorpus = join(SCENES_DIR, root, fixture);
      if (existsSync(inCorpus)) return inCorpus;
    }
    return null;
  }

  // Only bare names can use the index because several projects have a game.tscn.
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
    if (existsSync(SCENES_DIR)) walk(SCENES_DIR);
  }
  return sceneIndex.get(fixture.split('/').pop()) ?? null;
}
