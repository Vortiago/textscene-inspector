/// <reference types="vitest/globals" />

import { configure } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { unifyBinaryRealm } from './src/testing/vmRealm.js';
import { settleLazyImports, trackedLazy, trackedMemoisedImport } from './src/testing/lazyImports.js';
import { installDetachedPaint } from './src/r3f/canvasItemPass/detachedPaintSlot.js';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLazy(react.lazy) };
  return { ...mocked, default: mocked };
});
vi.mock('./src/resources/memoisedImport.js', async (importOriginal) => {
  const module = await importOriginal<typeof import('./src/resources/memoisedImport.js')>();
  return { ...module, memoisedImport: trackedMemoisedImport(module.memoisedImport) };
});
// A lazy chunk import lands before its file ends, so none reaches a closed module runner.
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
