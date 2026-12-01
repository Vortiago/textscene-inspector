import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';

/** Vitest configuration for the shared helpers, under happy-dom for the hooks. */
export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: 'textscene-utils',
      environment: 'happy-dom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
    },
  })
);
