import { gzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './paths.mjs';
import { reportGzipBudget } from './gzipBudget.mjs';
import { BUDGETS } from './budgets.mjs';
import { CHUNK_GRAPH_FILE } from '../../apps/textscene-web/scripts/chunkGraph.mjs';

export const WEB_DIST = join(REPO_ROOT, 'apps/textscene-web/dist');

/** The budget of each site edition's first paint, by its name in budgets.mjs. */
const BUDGET_NAMES = {
  // None: the dev first paint holds the fixture manifest, which grows with each fixture.
  dev: null,
  public: 'webPublicFirstPaint',
};

/** The chunks a first paint loads: each entry and its static imports. */
export function firstPaintChunks({ chunks }) {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const loaded = new Set(chunks.filter((chunk) => chunk.isEntry).map((chunk) => chunk.fileName));
  for (const fileName of loaded) for (const imported of byName.get(fileName).imports) loaded.add(imported);
  return [...loaded].map((fileName) => byName.get(fileName));
}

/** Every module the entry modules reach through static imports alone. */
export function staticClosure({ entryModules, staticImports }) {
  const reached = new Set(entryModules);
  for (const id of reached) for (const imported of staticImports[id] ?? []) reached.add(imported);
  return reached;
}

// A virtual module that no import names, such as `\0rolldown/runtime.js`, is the bundler's own runtime.
const isBundlerRuntime = (id) => id.startsWith('\0');

// A static import of the compiler makes it reachable even in scenes that use only built-in passes.
const isShaderLowering = (id) => id.replaceAll('\\', '/').includes('/shaders/language/lowering/');

/** The modules of `paintChunks` that must load only on demand. */
export function findEagerLazyOnlyModules(graph, paintChunks) {
  const targets = new Set(graph.dynamicTargets);
  const reached = staticClosure(graph);
  const isLazyOnly = (id) =>
    isShaderLowering(id) || targets.has(id) || !(reached.has(id) || isBundlerRuntime(id));
  return paintChunks.flatMap(({ modules }) => modules.filter(isLazyOnly));
}

/**
 * @param {string} dist the web previewer's build output
 * @returns {{ verdict: 'ok' | 'over-budget' | 'missing-build' | 'unknown-edition' | 'eager-lazy-only',
 *   measure: import('./measures.mjs').Measure | null }} the measure is null for a first paint with no budget
 */
export function checkWebFirstPaint(dist = WEB_DIST) {
  const graphPath = join(dist, CHUNK_GRAPH_FILE);
  if (!existsSync(graphPath)) {
    console.error(`\n[bundle-size] chunk graph not found: ${graphPath}`);
    console.error('[bundle-size] run `pnpm --filter @textscene/web-previewer build` first');
    return { verdict: 'missing-build', measure: null };
  }
  const graph = JSON.parse(readFileSync(graphPath, 'utf8'));
  if (!Object.hasOwn(BUDGET_NAMES, graph.edition)) {
    console.error(
      `[bundle-size] FAIL: expected a site edition of ${Object.keys(BUDGET_NAMES)}, got ${graph.edition}`
    );
    return { verdict: 'unknown-edition', measure: null };
  }
  const paintChunks = firstPaintChunks(graph);

  const eager = findEagerLazyOnlyModules(graph, paintChunks);
  if (eager.length > 0) {
    console.error(
      `[bundle-size] FAIL: ${eager.length} module(s) that must load on demand reached the first paint:`
    );
    for (const id of eager) console.error(`  ${id}`);
    return { verdict: 'eager-lazy-only', measure: null };
  }

  const budgetName = BUDGET_NAMES[graph.edition];
  if (!budgetName) {
    console.log(`[bundle-size] PASS: the ${graph.edition} first paint excludes on-demand modules.`);
    return { verdict: 'ok', measure: null };
  }
  const gz = paintChunks.reduce(
    (sum, { fileName }) => sum + gzipSync(readFileSync(join(dist, fileName))).length,
    0
  );
  const budget = BUDGETS[budgetName];
  const title = `Web previewer first paint, ${graph.edition} edition (${paintChunks.length} scripts)`;
  const verdict = reportGzipBudget(title, { gz }, budget, true) ? 'over-budget' : 'ok';
  return { verdict, measure: { name: budgetName, gz, budget } };
}
