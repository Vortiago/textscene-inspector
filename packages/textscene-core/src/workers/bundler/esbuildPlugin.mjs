import process from 'node:process';
import {
  COMPUTE_WORKER_MODULE,
  TEXTURE_WORKER_MODULE,
  WORKER_SCRIPTS,
  buildWorkerSource,
  workerSourceModule,
} from './buildWorkerSource.mjs';

export { COMPUTE_WORKER_MODULE, TEXTURE_WORKER_MODULE };

const NAMESPACE = 'worker-source';

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MODULES = new RegExp(`^(${Object.keys(WORKER_SCRIPTS).map(escaped).join('|')})$`);

/**
 * @param {{ minify: boolean, onMetafile: (metafile: import('esbuild').Metafile) => void }} options - `onMetafile`
 *   receives each worker bundle's metafile, whose inputs the outer build's own metafile does not list.
 * @returns {import('esbuild').Plugin}
 */
export function workerSourcesPlugin({ minify, onMetafile }) {
  return {
    name: 'worker-sources',
    setup(build) {
      build.onResolve({ filter: MODULES }, (args) => ({ path: args.path, namespace: NAMESPACE }));
      const workingDir = build.initialOptions.absWorkingDir ?? process.cwd();
      build.onLoad({ filter: /.*/, namespace: NAMESPACE }, async (args) => {
        const { text, metafile, inputFiles } = await buildWorkerSource({
          workingDir,
          minify,
          module: args.path,
        });
        onMetafile(metafile);
        return { contents: workerSourceModule(text), loader: 'js', watchFiles: inputFiles };
      });
    },
  };
}
