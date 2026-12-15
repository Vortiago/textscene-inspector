import type { Metafile } from 'esbuild';

export const TEXTURE_WORKER_MODULE: 'virtual:texture-worker-source';
export const COMPUTE_WORKER_MODULE: 'virtual:compute-worker-source';
export const WORKER_SCRIPTS: Readonly<Record<string, string>>;
export function buildWorkerSource(options: {
  workingDir: string;
  minify: boolean;
  module?: string;
}): Promise<{ text: string; metafile: Metafile; inputFiles: string[] }>;
export function workerSourceModule(text: string): string;
