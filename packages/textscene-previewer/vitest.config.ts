import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: 'textscene-previewer',
      environment: 'happy-dom',
      pool: 'vmThreads',
      setupFiles: ['./test-setup.ts'],
    },
  })
);
