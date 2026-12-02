import { defineConfig, mergeConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import sharedConfig from '../../vitest.shared';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    resolve: {
      // A test reaches core's own modules, the same files the renderer entry resolves to.
      alias: { '#core/': fileURLToPath(new URL('../textscene-core/src/', import.meta.url)) },
    },
    test: {
      name: 'textscene-previewer',
      environment: 'happy-dom',
      pool: 'vmThreads',
      setupFiles: ['./test-setup.ts'],
    },
  })
);
