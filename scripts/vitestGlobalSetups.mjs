import { fileURLToPath } from 'node:url';

/** What Vitest runs once before the tests of any package: the core build, then the fixture manifest. */
export const VITEST_GLOBAL_SETUPS = [
  'build-core-dist/vitestGlobalSetup.mjs',
  'generate-fixtures/vitestGlobalSetup.mjs',
].map((file) => fileURLToPath(new URL(file, import.meta.url)));
