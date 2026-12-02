import { lazy, Suspense, type ComponentType } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { settleLazyImports } from '@textscene/dev-kit';
import { ErrorBoundary } from '@textscene/utils/ErrorBoundary';
import { memoisedImport } from '../resources/memoisedImport';

/** A module that lands after `ms`, and records that it landed. */
function slowModule(ms: number): {
  load: () => Promise<{ default: ComponentType }>;
  hasLanded: () => boolean;
} {
  let hasLanded = false;
  const load = async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    hasLanded = true;
    return { default: () => null };
  };
  return { load, hasLanded: () => hasLanded };
}

/** Renders `Chunk` so it suspends, and draws nothing if its import fails. */
function renderSuspended(Chunk: ComponentType): void {
  render(
    <ErrorBoundary fallback={() => null}>
      <Suspense fallback={null}>
        <Chunk />
      </Suspense>
    </ErrorBoundary>
  );
}

describe('the test setup', () => {
  it('tracks the lazy every test file imports from react', async () => {
    const slow = slowModule(50);
    renderSuspended(lazy(slow.load));

    await act(settleLazyImports);

    expect(slow.hasLanded()).toBe(true);
  });

  it('tracks the memoisedImport every test file imports', async () => {
    const slow = slowModule(50);
    void memoisedImport(slow.load)();

    await settleLazyImports();

    expect(slow.hasLanded()).toBe(true);
  });
});
