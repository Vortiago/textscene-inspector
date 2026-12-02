/// <reference types="vitest/globals" />

import { afterEach, beforeEach, expect, vi } from 'vitest';
import { expectTitleNamesRecordedTiers, takeRecordedTiers } from './src/linter/testing/titleTier.js';
import { toBeAllAtTier, toBeAtTier } from './src/linter/testing/tierMatchers.js';
import { trackedLazy, trackedMemoisedImport } from './src/testing/lazyImports.js';
import { installViewTestHooks } from './src/testing/viewTestHooks.js';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLazy(react.lazy) };
  return { ...mocked, default: mocked };
});
vi.mock('./src/resources/memoisedImport.js', async (importOriginal) => {
  const module = await importOriginal<typeof import('./src/resources/memoisedImport.js')>();
  return { ...module, memoisedImport: trackedMemoisedImport(module.memoisedImport) };
});
installViewTestHooks();

// A test's title names only the tiers its helpers record, so the record starts empty for each test.
expect.extend({ toBeAtTier, toBeAllAtTier });
beforeEach(() => {
  takeRecordedTiers();
});
afterEach(({ task }) => {
  expectTitleNamesRecordedTiers(task.name);
});
