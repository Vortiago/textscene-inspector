import { relative } from 'node:path';

export const RENDER_WORKER_URL_MODULE = 'virtual:render-worker-url';
const RESOLVED_ID = `\0${RENDER_WORKER_URL_MODULE}`;

/**
 * The chunks the worker's entry reaches, which also run where no `document` exists.
 *
 * @param {Record<string, import('rollup').OutputChunk | import('rollup').OutputAsset>} bundle
 * @param {string} entryFileName
 */
export function chunksReachedFrom(bundle, entryFileName) {
  const reached = new Set();
  const visit = (fileName) => {
    const chunk = bundle[fileName];
    if (reached.has(fileName) || chunk?.type !== 'chunk') return;
    reached.add(fileName);
    for (const next of [...chunk.imports, ...chunk.dynamicImports]) visit(next);
  };
  visit(entryFileName);
  return reached;
}

/**
 * The render worker as an entry of the page's build, so the two share chunks (ADR-0122).
 *
 * @param {string} entry the worker's entry module, as an absolute path
 */
export function renderWorkerEntry(entry) {
  let isBuild = false;
  let root = '';
  let referenceId = '';
  /** Written by `generateBundle` before Vite's import analysis asks `resolveDependencies`. */
  let workerChunks = new Set();
  /** @type {import('vite').Plugin} */
  const plugin = {
    name: 'textscene-render-worker-entry',
    configResolved(config) {
      isBuild = config.command === 'build';
      root = config.root;
    },
    buildStart() {
      if (isBuild) referenceId = this.emitFile({ type: 'chunk', id: entry, name: 'renderWorker' });
    },
    resolveId: (id) => (id === RENDER_WORKER_URL_MODULE ? RESOLVED_ID : undefined),
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      if (isBuild) return `export default import.meta.ROLLUP_FILE_URL_${referenceId};`;
      // The dev server's own worker request, which serves the entry's graph as a worker's.
      const url = `/${relative(root, entry)}?worker_file&type=module`;
      return `export default new URL(${JSON.stringify(url)}, import.meta.url).href;`;
    },
    generateBundle: {
      order: 'pre',
      handler(_options, bundle) {
        workerChunks = chunksReachedFrom(bundle, this.getFileName(referenceId));
      },
    },
    writeBundle(_options, bundle) {
      for (const fileName of workerChunks) {
        const chunk = bundle[fileName];
        if (chunk?.type === 'chunk' && chunk.code.includes('__vite__mapDeps('))
          throw new Error(`expected no preload in ${fileName}, which the render worker runs, got one`);
      }
    },
  };
  return {
    plugin,
    /** For `build.modulePreload`: none from a chunk the worker reaches. */
    resolveDependencies: (_fileName, deps, { hostId }) => (workerChunks.has(hostId) ? [] : deps),
  };
}
