import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { settleLazyImports, trackedLoads } from './lazyImports';

/** A load that calls the import it is given, as `React.lazy` and `memoisedImport` do. */
const loadNow = (load: () => Promise<unknown>) => load();

/** A module that lands after `ms`, and records that it landed. */
function slowModule(ms: number): { load: () => Promise<never>; hasLanded: () => boolean } {
  let hasLanded = false;
  const load = async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    hasLanded = true;
    return undefined as never;
  };
  return { load, hasLanded: () => hasLanded };
}

describe('settleLazyImports', () => {
  it('waits for an import a tracked load started', async () => {
    const slow = slowModule(50);
    void trackedLoads(loadNow)(slow.load);

    await settleLazyImports();

    expect(slow.hasLanded()).toBe(true);
  });

  it('settles an import that fails', async () => {
    void trackedLoads(loadNow)(() => Promise.reject(new Error('expected failure'))).catch(() => {});

    await expect(settleLazyImports()).resolves.toBeUndefined();
  });

  it('fails, naming the count, when an import still loads at the time limit', async () => {
    let land: () => void = () => {};
    void trackedLoads(loadNow)(
      () => new Promise<never>((resolve) => (land = () => resolve(undefined as never)))
    );
    vi.useFakeTimers();
    onTestFinished(async () => {
      vi.useRealTimers();
      land();
      await settleLazyImports();
    });

    const settled = expect(settleLazyImports()).rejects.toThrow('found 1 still loading');
    await vi.runAllTimersAsync();

    await settled;
  });
});
