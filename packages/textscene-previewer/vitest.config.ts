import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: 'textscene-previewer',
      environment: 'happy-dom',
      pool: 'vmThreads',
      // The view's test environment, which every suite that mounts the view needs.
      setupFiles: ['@textscene/core/viewTestSetup'],
    },
  })
);
