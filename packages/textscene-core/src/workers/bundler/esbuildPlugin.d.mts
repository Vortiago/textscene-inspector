import type { Metafile, Plugin } from 'esbuild';

export const TEXTURE_WORKER_MODULE: 'virtual:texture-worker-source';
export const COMPUTE_WORKER_MODULE: 'virtual:compute-worker-source';
export function workerSourcesPlugin(options: {
  minify: boolean;
  onMetafile: (metafile: Metafile) => void;
}): Plugin;
