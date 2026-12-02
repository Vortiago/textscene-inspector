/// <reference types="vitest/globals" />

import { configure } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { unifyBinaryRealm } from '#core/testing/vmRealm.js';
import { settleLazyImports, trackedLazy, trackedMemoisedImport } from '#core/testing/lazyImports.js';
import { installDetachedPaint } from '#core/r3f/canvasItemPass/detachedPaintSlot.js';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLazy(react.lazy) };
  return { ...mocked, default: mocked };
});
vi.mock('#core/resources/memoisedImport.js', async (importOriginal) => {
  const module = await importOriginal<typeof import('#core/resources/memoisedImport.js')>();
  return { ...module, memoisedImport: trackedMemoisedImport(module.memoisedImport) };
});
afterAll(settleLazyImports);
beforeEach(async () => {
  (await import('#core/r3f/controls/native/text/useSettledFont.js')).resetLoaderlessFonts();
  (await import('#core/r3f/controls/native/testing/testSettledFonts.js')).resetTestSettledFonts();
});
beforeAll(async () => {
  installDetachedPaint((await import('#core/r3f/testing/detachedPaint.js')).DETACHED_PAINT);
});

// The vmThreads pool splits Node's realm from the test's.
unifyBinaryRealm();
// A full-shell mount can outlast 1 s on a contended CI runner.
configure({ asyncUtilTimeout: process.env.CI ? 5000 : 1000 });
