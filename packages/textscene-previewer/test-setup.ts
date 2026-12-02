/// <reference types="vitest/globals" />

import { vi } from 'vitest';
import { trackedLazy, trackedMemoisedImport } from '#core/testing/lazyImports.js';
import { installViewTestHooks } from '#core/testing/viewTestHooks.js';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLazy(react.lazy) };
  return { ...mocked, default: mocked };
});
vi.mock('#core/resources/memoisedImport.js', async (importOriginal) => {
  const module = await importOriginal<typeof import('#core/resources/memoisedImport.js')>();
  return { ...module, memoisedImport: trackedMemoisedImport(module.memoisedImport) };
});
installViewTestHooks();
