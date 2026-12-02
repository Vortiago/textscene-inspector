import { useLayoutEffect, useMemo, type DependencyList } from 'react';

/** What a test opens from a text: a scene, for one. */
export interface OpenedFromSource {
  setSource(source: string): void;
  dispose(): void;
}

/**
 * What `open` makes, made again when `deps` change, given each new `source`, disposed when replaced.
 *
 * @canonical In tests, a scene opened from a text that a component follows
 */
export function useOpened<T extends OpenedFromSource>(
  open: () => T,
  source: string,
  deps: DependencyList
): T {
  // `source` is left out: a new text goes to the same object, below.
  const opened = useMemo(open, deps);
  useLayoutEffect(() => {
    opened.setSource(source);
  }, [opened, source]);
  useLayoutEffect(() => () => opened.dispose(), [opened]);
  return opened;
}
