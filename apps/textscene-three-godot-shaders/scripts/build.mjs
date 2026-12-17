/**
 * Builds `@textscene/three-godot-shaders`: one ESM bundle of core's shader module, its esbuild
 * metafile (not published), one declaration file that imports nothing from the workspace, and the
 * third-party notices of the code the bundle holds. three.js stays external, so the consumer's app
 * has one copy of it.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { workerSourcesPlugin } from '../../../packages/textscene-core/src/workers/bundler/esbuildPlugin.mjs';
import { buildBundles, packageLayout, writeBesideBundle } from '../../../scripts/packageBuild.mjs';
import { mergedFileInputs } from '../../../scripts/third-party-notices.mjs';

const layout = packageLayout(import.meta.url);
const manifest = JSON.parse(readFileSync(resolve(layout.packageDir, 'package.json'), 'utf8'));

/** The compute worker's metafile, which the bundle's own metafile does not list. */
const workerMetafiles = [];

const metafile = await buildBundles(layout, {
  entries: [{ in: layout.entry, out: 'index' }],
  external: Object.keys(manifest.peerDependencies),
  platform: 'neutral',
  // The compute worker, as one script string the bundle starts from a blob URL (ADR-0042).
  plugins: [workerSourcesPlugin({ minify: true, onMetafile: (worker) => workerMetafiles.push(worker) })],
});
writeBesideBundle(layout, { ...metafile, inputs: mergedFileInputs([metafile, ...workerMetafiles]).inputs });
