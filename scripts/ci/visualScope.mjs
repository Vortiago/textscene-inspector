/** Paths that no golden scene reads. Any other path runs the goldens, so a new directory does too. */
export const NON_RENDERING_PATHS = [
  // Prose, and the parity gallery's own images, which are not goldens.
  /\.md$/,
  /^docs\//,
  /^LICENSE$/,
  // Tests and test kits run in the unit shards.
  /\.test\.(ts|tsx|js|mjs)$/,
  /\.testkit\.ts$/,
  // Agent and hook configuration.
  /^\.claude\//,
  /^githooks\//,
  // Repository configuration, except ci.yml, the actions it runs and the image its capture jobs
  // run in, which define the run.
  /^\.github\/(?!workflows\/ci\.yml$|actions\/|ci-image\/)/,
  // The other apps: the harness builds and drives the web previewer alone.
  /^apps\/textscene-(linter|vscode)\//,
  // The linter's half of core. It feeds the Source pane's gutter, never the canvas.
  /^packages\/textscene-core\/src\/linter\//,
  /^packages\/textscene-core\/src\/.+\/(linter|linterParser|index\.linter)\.ts$/,
  // Scripts the harness never imports: it imports visual/, godot-ref/, showcase/, perf/, corpusRoots.mjs.
  /^scripts\/githooks\/(check|lintFixtures|prePush|pushedRanges|runChecks)\.mjs$/,
  /^scripts\/(vendor|compare-docs|coverage-report|new-node-slice|vscode|e2e|ci)\//,
  /^scripts\/(coverage-report|new-node-slice|check-bundle-size|check-public-site)\.mjs$/,
];

/** True for a path a golden scene may render through: any path not listed above. */
export function rendersGoldens(path) {
  return !NON_RENDERING_PATHS.some((pattern) => pattern.test(path));
}
