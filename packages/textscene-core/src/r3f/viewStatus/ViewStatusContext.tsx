import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import { createViewStatusStore, type ViewStatusSource, type ViewStatusStore } from './viewStatus.js';

const ViewStatusContext = createContext<ViewStatusStore | null>(null);
ViewStatusContext.displayName = 'ViewStatusContext';

/** `store` where the caller holds the slot itself, as `mountScene` does. */
export function ViewStatusProvider({ store, children }: { store?: ViewStatusStore; children: ReactNode }) {
  const [own] = useState(() => (store ? null : createViewStatusStore()));
  return <ViewStatusContext.Provider value={store ?? own}>{children}</ViewStatusContext.Provider>;
}

/** A host's own store wins, so `mountScene` reads the store its canvas reports to. */
export function ViewStatusScope({ children }: { children: ReactNode }) {
  if (useViewStatusStore()) return children;
  return <ViewStatusProvider>{children}</ViewStatusProvider>;
}

/** Null with no provider, so a canvas mounted alone in a test still renders. */
export function useViewStatusStore(): ViewStatusStore | null {
  return useContext(ViewStatusContext);
}

/** A view a render worker draws: the page reads its status here, with no store of its own. */
const ViewStatusSourceContext = createContext<ViewStatusSource | null>(null);
ViewStatusSourceContext.displayName = 'ViewStatusSourceContext';

export function ViewStatusSourceProvider({
  source,
  children,
}: {
  source: ViewStatusSource;
  children: ReactNode;
}) {
  return <ViewStatusSourceContext.Provider value={source}>{children}</ViewStatusSourceContext.Provider>;
}

/**
 * What a reader of the status reads, wherever the view draws. Null with no provider.
 *
 * @canonical The view status a reader reads, wherever the view draws
 */
export function useViewStatusSource(): ViewStatusSource | null {
  const store = useViewStatusStore();
  return useContext(ViewStatusSourceContext) ?? store;
}

/** `read` of the status, or false with no provider. */
function useStatusFlag(read: (store: ViewStatusStore) => boolean): boolean {
  const store = useViewStatusStore();
  return useSyncExternalStore(store?.subscribe ?? subscribeToNothing, () => (store ? read(store) : false));
}

/** An In-game capture reads the full window, so that view draws its target at full size until then. */
export function useIsCapturePending(): boolean {
  return useStatusFlag((store) => store.isCapturePending());
}
