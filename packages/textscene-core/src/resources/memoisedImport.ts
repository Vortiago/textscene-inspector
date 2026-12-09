/** A dynamic import loaded once and shared by every caller, which also reports how far it has got. */

import * as logger from '@textscene/utils/logger';

/** The module once its import lands, or why a reader has none: still loading, or failed for good. */
export type LazyState<T> = { module: T } | 'loading' | 'failed';

/** A dynamic import loaded once, which also reports how far it has got. */
export interface LazyImport<T> {
  (): Promise<T>;
  state(): LazyState<T>;
}

/**
 * `load` once, on the first call, shared by every later call. A failed import stays failed.
 *
 * @canonical A dynamic import loaded once
 */
export function memoisedImport<T>(load: () => Promise<T>): LazyImport<T> {
  let pending: Promise<T> | null = null;
  let state: LazyState<T> = 'loading';
  const memoised = () => {
    if (pending) return pending;
    pending = load().then(
      (module) => {
        state = { module };
        return module;
      },
      (error: unknown) => {
        state = 'failed';
        // A caller only sees the module stay null, so the view that needs it would draw nothing silently.
        logger.error('[Modules] expected a lazy import to load, it failed', error);
        throw error;
      }
    );
    return pending;
  };
  return Object.assign(memoised, { state: () => state });
}
