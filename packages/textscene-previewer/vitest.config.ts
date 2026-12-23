import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: 'textscene-previewer',
      environment: 'happy-dom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      pool: 'vmThreads',
      // Core's setup for a test that mounts the view, which the shell's tests do.
      setupFiles: ['../textscene-core/view-test-setup.ts'],
    },
  })
);
