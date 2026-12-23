import { bundledPackageDirs } from '../workspace.mjs';

/** The package whose build writes the measured webview. */
const WEBVIEW_PACKAGE = 'textscene-inspector';

/** Written once by the first `isBundleInput` call: a hook run never changes the workspace. */
let sourceRoots;

/**
 * Whether the webview build reads `path`: a source of a package it bundles, other than a document.
 *
 * @canonical Whether the webview build reads a path
 */
export function isBundleInput(path) {
  sourceRoots ??= bundledPackageDirs(WEBVIEW_PACKAGE).map((dir) => `${dir}/`);
  if (path.endsWith('.md')) return false;
  return sourceRoots.some((root) => path.startsWith(`${root}src/`) || path === `${root}esbuild.config.mjs`);
}
