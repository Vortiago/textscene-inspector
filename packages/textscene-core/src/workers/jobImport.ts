/** @canonical ordered, removable job callbacks while a shared module is loading */
export function jobImport<T>(load: () => Promise<T>) {
  type Listener = { ready: (module: T) => void; failed: (error: unknown) => void };
  let pending: Set<Listener> | undefined;

  // Only the set is retained by the import, even if it never settles.
  async function dispatch(batch: Set<Listener>) {
    // Install cancellation before invoking the loader, which can itself trigger an abort.
    await Promise.resolve();
    if (!batch.size) {
      pending = undefined;
      return;
    }
    let result: { module: T } | { error: unknown };
    try {
      result = { module: await load() };
    } catch (error) {
      result = { error };
    }
    pending = undefined;
    for (const listener of batch) {
      batch.delete(listener);
      try {
        if ('error' in result) throw result.error;
        listener.ready(result.module);
      } catch (error) {
        listener.failed(error);
      }
    }
  }

  return (ready: Listener['ready'], failed: Listener['failed']) => {
    if (!pending) {
      pending = new Set();
      void dispatch(pending);
    }
    const batch = pending;
    const listener = { ready, failed };
    batch.add(listener);
    return () => batch.delete(listener);
  };
}
