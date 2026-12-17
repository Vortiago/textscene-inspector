import { useEffect, useState } from 'react';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';

/** A listener registration that answers its own removal, as each worker event of a render thread does. */
export type Listen<T> = (listener: (value: T) => void) => () => void;

/**
 * A page store that holds the last value the worker sent, `initial` until the first.
 *
 * @canonical A page store mirroring a render-worker event
 */
export function useMirroredStore<T>(initial: () => T, listen: Listen<T>): ExternalStore<T> {
  const [store] = useState(() => createExternalStore(initial()));
  useEffect(() => listen(store.set), [listen, store]);
  return store;
}

/**
 * Sends the store's value now, as a value written on mount predates the subscription, and on each change.
 *
 * @canonical A worker store sent to the page on each change
 */
export function useSentStore<T>(store: ExternalStore<T>, send: (value: T) => void): void {
  useEffect(() => {
    const sendCurrent = () => send(store.get());
    sendCurrent();
    return store.subscribe(sendCurrent);
  }, [store, send]);
}
