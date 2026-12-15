import path from 'node:path';
import * as esbuild from 'esbuild';

export const TEXTURE_WORKER_MODULE = 'virtual:texture-worker-source';
export const COMPUTE_WORKER_MODULE = 'virtual:compute-worker-source';

/** The script each worker module bundles. */
export const WORKER_SCRIPTS = {
  [TEXTURE_WORKER_MODULE]: path.resolve(import.meta.dirname, '../workerScript.ts'),
  [COMPUTE_WORKER_MODULE]: path.resolve(
    import.meta.dirname,
    '../../shaders/compute/worker/computeWorkerScript.ts'
  ),
};

/**
 * @param {{ workingDir: string, minify: boolean, module?: string }} options - `workingDir` is the outer
 *   build's, so the worker's metafile inputs merge with its own; `module` names the worker, the texture
 *   worker where none is named.
 * @returns {Promise<{ text: string, metafile: esbuild.Metafile, inputFiles: string[] }>} the script, its
 *   metafile, and the absolute path of each file it holds, for a bundler's watch list.
 */
export async function buildWorkerSource({ workingDir, minify, module = TEXTURE_WORKER_MODULE }) {
  const script = WORKER_SCRIPTS[module];
  const result = await esbuild.build({
    absWorkingDir: workingDir,
    entryPoints: [script],
    bundle: true,
    write: false,
    // One classic script: a blob worker has no base URL to resolve a chunk against.
    format: 'iife',
    platform: 'browser',
    // es2022, not lower: a lowered class field is a defineProperty, and the noise built 2.6 times slower.
    target: 'es2022',
    minify,
    metafile: true,
    // Core's TS source, the code its dist compiles, so the worker builds without a dist.
    conditions: ['@textscene/source'],
    logLevel: 'silent',
  });
  const [output] = result.outputFiles;
  if (!output) throw new Error(`expected one worker bundle from ${script}, got none`);
  const inputFiles = Object.keys(result.metafile.inputs).map((input) => path.resolve(workingDir, input));
  return { text: output.text, metafile: result.metafile, inputFiles };
}

/** The module text a bundler serves for a worker module. */
export function workerSourceModule(text) {
  return `export default ${JSON.stringify(text)};`;
}
