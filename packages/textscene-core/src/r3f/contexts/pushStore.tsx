/**
 * The keyed store an AnimationPlayer pushes sampled values through to the nodes that show them
 * (ADR-0016, ADR-0017). A value changes each frame, so it reaches a node through a listener, never
 * through React state that would render the scene again. The store keeps the last value of a key, so
 * a node that mounts mid-playback starts on it.
 */

import { createContext, useCallback, useContext, useRef, useSyncExternalStore, type ReactNode } from 'react';

type Listener<T> = (value: T | null) => void;

export interface PushStore<T> {
  /** The driver writes `value` to `key`, or `null` to release it. */
  set(key: string, value: T | null): void;
  /** Calls `listener` at once with the value written now, if any, then on every write. It answers the function that stops it. */
  subscribe(key: string, listener: Listener<T>): () => void;
  /** Whether each of these values is the last write of its key, so no other driver has the key. */
  holds(written: ReadonlyMap<string, T>): boolean;
}

function createPushStore<T>(): PushStore<T> {
  /** Written only by `set`: the values written now. A release deletes the key. */
  const values = new Map<string, T>();
  const listeners = new Map<string, Set<Listener<T>>>();
  return {
    set(key, value) {
      if (value === null) values.delete(key);
      else values.set(key, value);
      listeners.get(key)?.forEach((listener) => listener(value));
    },
    subscribe(key, listener) {
      const listening = listeners.get(key) ?? new Set<Listener<T>>();
      listening.add(listener);
      listeners.set(key, listening);
      const written = values.get(key);
      if (written !== undefined) listener(written);
      return () => {
        listening.delete(listener);
      };
    },
    holds(written) {
      for (const [key, value] of written) if (values.get(key) !== value) return false;
      return true;
    },
  };
}

const NO_STORE: PushStore<never> = {
  set: () => {},
  subscribe: () => () => {},
  holds: () => false,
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
