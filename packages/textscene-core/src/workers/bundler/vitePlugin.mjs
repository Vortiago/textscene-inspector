import process from 'node:process';
import { WORKER_SCRIPTS, buildWorkerSource, workerSourceModule } from './buildWorkerSource.mjs';

// The `\0` prefix is Rollup's mark for a virtual module, which no other plugin tries to load.
const RESOLVED_PREFIX = '\0';

/** @returns {import('vite').Plugin} */
export function workerSources() {
  let minify = false;
  return {
    name: 'worker-sources',
    configResolved(config) {
      minify = config.command === 'build';
    },
    resolveId: (id) => (Object.hasOwn(WORKER_SCRIPTS, id) ? `${RESOLVED_PREFIX}${id}` : undefined),
    async load(id) {
      const module = id.slice(RESOLVED_PREFIX.length);
      if (!id.startsWith(RESOLVED_PREFIX) || !Object.hasOwn(WORKER_SCRIPTS, module)) return undefined;
      const { text, inputFiles } = await buildWorkerSource({ workingDir: process.cwd(), minify, module });
      for (const file of inputFiles) this.addWatchFile(file);
      return workerSourceModule(text);
    },
  };
}
