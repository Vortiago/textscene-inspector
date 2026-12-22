import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';
import { renderWorkerEntry } from './scripts/renderWorkerEntry.mjs';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    // The page imports the worker's URL from it.
    plugins: [
      renderWorkerEntry(fileURLToPath(new URL('./src/renderWorkerEntry.ts', import.meta.url))).plugin,
    ],
    test: {
      name: '@textscene/web-previewer',
      environment: 'happy-dom',
      setupFiles: ['./src/test-setup.ts'],
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      coverage: {
        include: ['src/**/*.ts'],
        exclude: ['src/test-setup.ts'],
      },
    },
  })
);
