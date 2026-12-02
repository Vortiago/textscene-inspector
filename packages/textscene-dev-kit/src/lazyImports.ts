/** Below Vitest's 10 s hook timeout, so a stuck import fails with this module's message. */
const SETTLE_TIMEOUT_MS = 8000;

/** Written only by `tracked`. An entry clears when its import lands or fails. */
const loadingImports = new Set<Promise<unknown>>();

/** Tracks `load`'s import until it lands or fails, and gives it back unchanged. */
function tracked<T>(load: () => Promise<T>): Promise<T> {
  const loading = load();
  const clear = () => loadingImports.delete(loading);
  loadingImports.add(loading);
  loading.then(clear, clear);
  return loading;
}

/** `loadWith`, such as `React.lazy`, with each import it starts tracked until it lands or fails. */
export function trackedLoads<L extends (load: () => Promise<never>) => unknown>(loadWith: L): L {
  const wrapped = (load: () => Promise<never>) => loadWith(() => tracked(load));
  return wrapped as L;
}

/**
 * Waits for each tracked import: one still loading at a file's end asks a closed module runner for code.
 *
 * @canonical In tests, every lazy chunk import a test file started
 */
export async function settleLazyImports(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'timed out'>((resolve) => {
    timer = setTimeout(() => resolve('timed out'), SETTLE_TIMEOUT_MS);
  });
  try {
    // A loop, not one wait: a chunk that lands can render a lazy child whose import starts later.
    while (loadingImports.size > 0) {
      const outcome = await Promise.race([Promise.allSettled(loadingImports), timedOut]);
      if (outcome === 'timed out') {
        throw new Error(
          `expected every lazy chunk import to land within ${SETTLE_TIMEOUT_MS} ms, found ${loadingImports.size} still loading`
        );
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
