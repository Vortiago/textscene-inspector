/// <reference types="vitest/globals" />

import { configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';
import { settleLazyImports, trackedLoads } from '@textscene/dev-kit';
import { expectTitleNamesRecordedTiers, takeRecordedTiers } from './src/linter/testing/titleTier.js';
import { toBeAllAtTier, toBeAtTier } from './src/linter/testing/tierMatchers.js';
import { unifyBinaryRealm } from './src/testing/vmRealm.js';
import { installDetachedPaint } from './src/r3f/canvasItemPass/detachedPaintSlot.js';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLoads(react.lazy) };
  return { ...mocked, default: mocked };
});
vi.mock('./src/resources/memoisedImport.js', async (importOriginal) => {
  const module = await importOriginal<typeof import('./src/resources/memoisedImport.js')>();
  return { ...module, memoisedImport: trackedLoads(module.memoisedImport) };
});
afterAll(settleLazyImports);
// A tree with no resource loader reads one module store of settled fonts.
beforeEach(async () => {
  (await import('./src/r3f/controls/native/text/useSettledFont.js')).resetLoaderlessFonts();
  (await import('./src/r3f/controls/native/testing/testSettledFonts.js')).resetTestSettledFonts();
});
// A component test may mount a drawn node with no shared live tree.
beforeAll(async () => {
  installDetachedPaint((await import('./src/r3f/testing/detachedPaint.js')).DETACHED_PAINT);
});

// The vmThreads pool splits Node's realm from the test's.
unifyBinaryRealm();
// A full-shell mount can outlast 1 s on a contended CI runner.
configure({ asyncUtilTimeout: process.env.CI ? 5000 : 1000 });

// A test's title names only the tiers its helpers record, so the record starts empty for each test.
expect.extend({ toBeAtTier, toBeAllAtTier });
beforeEach(() => {
  takeRecordedTiers();
});
afterEach(({ task }) => {
  expectTitleNamesRecordedTiers(task.name);
});
