import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { maxWorkers, sourceResolve } from '../../vitest.shared';
import { renderWorkerEntry } from './scripts/renderWorkerEntry.mjs';

export default defineConfig({
  // Resolve @textscene/core to its TS source so a fresh checkout tests without
  // building core's dist first. See vitest.shared.ts (sourceResolve).
  ...sourceResolve,
  // The page imports the worker's URL from it.
  plugins: [renderWorkerEntry(fileURLToPath(new URL('./src/renderWorkerEntry.ts', import.meta.url))).plugin],
  test: {
    name: '@textscene/web-previewer',
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    maxWorkers,
    fileParallelism: true,
    maxConcurrency: 15,
    // Same formula as vitest.shared.ts: keeps each module's transform between runs.
    fsModuleCache: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.{test,spec}.ts', 'src/test-setup.ts'],
    },
  },
});
