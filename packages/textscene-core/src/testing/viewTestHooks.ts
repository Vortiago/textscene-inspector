import { configure } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { unifyBinaryRealm } from './vmRealm.js';
import { settleLazyImports } from './lazyImports.js';
import { installDetachedPaint } from '../r3f/canvasItemPass/detachedPaintSlot.js';

/** The hooks of a setup that mounts the view. Vitest hoists `vi.mock` per file, so mocks stay there. */
export function installViewTestHooks(): void {
  // A lazy chunk import lands before its file ends, so none reaches a closed module runner.
  afterAll(settleLazyImports);
  // A tree with no resource loader reads one module store of settled fonts.
  beforeEach(async () => {
    (await import('../r3f/controls/native/text/useSettledFont.js')).resetLoaderlessFonts();
    (await import('../r3f/controls/native/testing/testSettledFonts.js')).resetTestSettledFonts();
  });
  // A component test may mount a drawn node with no shared live tree.
  beforeAll(async () => {
    installDetachedPaint((await import('../r3f/testing/detachedPaint.js')).DETACHED_PAINT);
  });
  // The vmThreads pool splits Node's realm from the test's.
  unifyBinaryRealm();
  // A full-shell mount can outlast 1 s on a contended CI runner.
  configure({ asyncUtilTimeout: process.env.CI ? 5000 : 1000 });
}
