import { defineConfig, mergeConfig } from 'vitest/config';
import sharedConfig from '../../vitest.shared';

export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: 'textscene-inspector',
      environment: 'node',
      setupFiles: ['./src/test-setup.ts'],
      include: ['src/**/*.{test,spec}.ts'],
      // The mocha suites that run inside VS Code.
      exclude: ['src/test/**/*.{test,spec}.ts'],
      coverage: {
        include: ['src/**/*.ts'],
        // The setup file is test scaffolding, which would count as uncovered production source.
        exclude: ['src/test-setup.ts'],
      },
    },
  })
);
