import { createContext, useCallback, useContext, useRef, useSyncExternalStore, type ReactNode } from 'react';

type Listener<T> = (value: T | null) => void;

export interface PushStore<T> {
  /** Shows the `value` of `driver` over the others. Null releases it, and shows the one before. */
  set(key: string, value: T | null, driver?: object): void;
  /** Changes the value of `driver`, in the order of the last `set` of each driver. */
  hold(key: string, value: T, driver: object): void;
  /** Calls `listener` now with the shown value, if any, and on each change, until the answer is called. */
  subscribe(key: string, listener: Listener<T>): () => void;
}

/** Stands for each caller that names no driver. */
const UNNAMED_DRIVER = {};

interface Write<T> {
  driver: object;
  value: T;
}

/** @perFrame */
function indexOfDriver<T>(writes: readonly Write<T>[], driver: object): number {
  for (let i = writes.length - 1; i >= 0; i--) if (writes[i]!.driver === driver) return i;
  return -1;
}

/** @perFrame */
function moveToEnd<T>(writes: Write<T>[], index: number): Write<T> {
  const moved = writes[index]!;
  for (let i = index + 1; i < writes.length; i++) writes[i - 1] = writes[i]!;
  writes[writes.length - 1] = moved;
  return moved;
}

function createPushStore<T>(): PushStore<T> {
  /** Written only by `set` and `hold`: one write for each driver of a key, and the shown one last. */
  const writesOf = new Map<string, Write<T>[]>();
  /** Written only by `set`: the count of writes at the last one of each driver. */
  const lastSet = new WeakMap<object, number>();
  /** Written only by `set`. */
  let setCount = 0;
  const listeners = new Map<string, Set<Listener<T>>>();
  const shownAt = (key: string) => writesOf.get(key)?.at(-1);
  const show = (key: string) => {
    const value = shownAt(key)?.value ?? null;
    listeners.get(key)?.forEach((listener) => listener(value));
  };
  const writesAt = (key: string) => {
    let writes = writesOf.get(key);
    if (!writes) writesOf.set(key, (writes = []));
    return writes;
  };
  const release = (key: string, driver: object) => {
    const writes = writesAt(key);
    const index = indexOfDriver(writes, driver);
    if (index < 0) return;
    moveToEnd(writes, index);
    writes.pop();
    if (index === writes.length) show(key);
  };
  const insert = (writes: Write<T>[], write: Write<T>) => {
    const count = lastSet.get(write.driver) ?? 0;
    let index = writes.length;
    for (; index > 0 && (lastSet.get(writes[index - 1]!.driver) ?? 0) > count; index--)
      writes[index] = writes[index - 1]!;
    writes[index] = write;
  };
  return {
    set(key, value, driver = UNNAMED_DRIVER) {
      if (value === null) return release(key, driver);
      lastSet.set(driver, ++setCount);
      const writes = writesAt(key);
      const index = indexOfDriver(writes, driver);
      if (index < 0) writes.push({ driver, value });
      else moveToEnd(writes, index).value = value;
      show(key);
    },
    hold(key, value, driver) {
      const writes = writesAt(key);
      const index = indexOfDriver(writes, driver);
      if (index < 0) insert(writes, { driver, value });
      else writes[index]!.value = value;
      if (shownAt(key)!.driver === driver) show(key);
    },
    subscribe(key, listener) {
      const listening = listeners.get(key) ?? new Set<Listener<T>>();
      listening.add(listener);
      listeners.set(key, listening);
      const shown = shownAt(key);
      if (shown) listener(shown.value);
      return () => {
        listening.delete(listener);
      };
    },
  };
}

const NO_STORE: PushStore<never> = {
  set: () => {},
  hold: () => {},
  subscribe: () => () => {},
};

/** A provider and a reader for one kind of pushed value. With no provider, the reader gets a store that reaches no one. */
export function createPushStoreContext<T>(displayName: string): {
  Provider: (props: { children: ReactNode }) => ReactNode;
  useStore: () => PushStore<T>;
} {
  const Context = createContext<PushStore<T>>(NO_STORE);
  Context.displayName = displayName;
  return {
    Provider: ({ children }) => {
      const store = useRef<PushStore<T> | null>(null);
      store.current ??= createPushStore<T>();
      return <Context.Provider value={store.current}>{children}</Context.Provider>;
    },
    useStore: () => useContext(Context),
  };
}

/** Folds the value at `key`, or null for a release, into the state. An equal state renders nothing. */
export type PushFold<T, S> = (state: S, key: string, value: T | null) => S;

/** Joins keys into one subscription key: a store key holds no null character. */
const KEY_SEPARATOR = '\0';

/**
 * The state the writes at `keys` fold into, rendered before the frame that writes them draws.
 *
 * @canonical React state folded from pushed values, rendered before the frame that pushes them draws
 */
export function usePushedFold<T, S>(
  store: PushStore<T>,
  keys: readonly string[],
  fold: PushFold<T, S>,
  empty: S
): S {
  const state = useRef(empty);
  const foldRef = useRef(fold);
  foldRef.current = fold;
  const joined = keys.join(KEY_SEPARATOR);
  const subscribe = useCallback(
    (changed: () => void) => {
      const stops = (joined === '' ? [] : joined.split(KEY_SEPARATOR)).map((key) =>
        store.subscribe(key, (value) => {
          const next = foldRef.current(state.current, key, value);
          if (next === state.current) return;
          state.current = next;
          changed();
        })
      );
      return () => {
        stops.forEach((stop) => stop());
        state.current = empty;
      };
    },
    [store, joined, empty]
  );
  return useSyncExternalStore(subscribe, () => state.current);
}
