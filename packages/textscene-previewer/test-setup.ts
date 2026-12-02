/// <reference types="vitest/globals" />

import { configure } from '@testing-library/react';
import { afterAll, vi } from 'vitest';
import { settleLazyImports, trackedLoads } from '@textscene/dev-kit';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  const mocked = { ...react, lazy: trackedLoads(react.lazy) };
  return { ...mocked, default: mocked };
});
afterAll(settleLazyImports);

// A full-shell mount can outlast 1 s on a contended CI runner.
configure({ asyncUtilTimeout: process.env.CI ? 5000 : 1000 });
