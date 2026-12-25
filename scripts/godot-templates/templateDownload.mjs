import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { godotVersion } from '../godot-shader-language/readSource.mjs';
import { sha256 } from '../download.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { fetchShallowPaths } from '../vendor-git.mjs';
import { fsrPaths, templatePaths } from './templateFiles.mjs';

export const CHECKSUMS_PATH = join(REPO_ROOT, 'scripts/godot-templates/templateChecksums.generated.json');

const GODOT_REPOSITORY_URL = 'https://github.com/godotengine/godot.git';

/** Godot's release tag, such as `4.6.3-stable`, from the text of its `version.py`. */
export function godotTag(versionPy) {
  const status = /^status = "(\w+)"$/m.exec(versionPy);
  if (!status) throw new Error('expected status = "<word>" in version.py, found none');
  return `${godotVersion(versionPy)}-${status[1]}`;
}

/** The paths of Godot's tree that the template files read: `version.py`, each template and FSR's includes. */
function treePaths(godotDir) {
  return ['version.py', ...[...templatePaths(godotDir), ...fsrPaths(godotDir)].map(({ path }) => path)];
}

/** The checksums file for Godot's tree at `godotDir`: its tag and the sha256 of each path it reads. */
export function renderChecksums(godotDir) {
  const files = Object.fromEntries(
    treePaths(godotDir).map((path) => [path, sha256(readFileSync(join(godotDir, path)))])
  );
  const tag = godotTag(readFileSync(join(godotDir, 'version.py'), 'utf8'));
  return `${JSON.stringify({ tag, files }, null, 2)}\n`;
}

/** Throws with the file and both sums on a sha256 mismatch, so a moved tag fails the build. */
export function downloadTemplateTree({ tag, files }, outDir, fetchTree = fetchShallowPaths) {
  fetchTree(GODOT_REPOSITORY_URL, tag, outDir, Object.keys(files));
  for (const [path, expected] of Object.entries(files)) {
    const found = sha256(readFileSync(join(outDir, path)));
    if (found !== expected)
      throw new Error(`expected sha256 ${expected} for ${path} at ${tag}, got ${found}`);
  }
}
