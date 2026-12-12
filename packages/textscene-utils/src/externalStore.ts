export interface ExternalStore<T> {
  /** Safe to call during render. */
  get(): T;
  /** An `Object.is`-equal value notifies nobody. A throwing subscriber stops none of the others. */
  set(value: T): void;
  /** Returns the unsubscribe function. */
  subscribe(onStoreChange: () => void): () => void;
}

/**
 * @canonical A value that changes often and that few components read
 */
export function createExternalStore<T>(initial: T): ExternalStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();

  return {
    get: () => value,
    /** @perFrame */
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      notifyAll(listeners);
    },
    subscribe: (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
      };
    },
  };
}

/** The first failure of the notify under way. Each `notifyAll` saves the outer notify's and restores it. */
let hasFailed = false;
let firstFailure: unknown;

function callListener(listener: () => void): void {
  try {
    listener();
  } catch (error) {
    if (!hasFailed) firstFailure = error;
    hasFailed = true;
  }
}

/** @perFrame */
function notifyAll(listeners: ReadonlySet<() => void>): void {
  const outerHasFailed = hasFailed;
  const outerFailure = firstFailure;
  hasFailed = false;
  listeners.forEach(callListener);
  const failed = hasFailed;
  const failure = firstFailure;
  hasFailed = outerHasFailed;
  firstFailure = outerFailure;
  if (failed) throw failure;
}
