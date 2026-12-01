import { createContext, useContext, useState } from 'react';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { useExternalStoreSelection } from '@textscene/utils/useExternalStore';
import type { Scene, UndrawnNode, ViewFreelook, ViewStatus } from '../../renderer.js';
import { ROOT_WINDOW_PATH } from '../../../godot/scene/window.js';

/** The status the shell's view last reported, and how many times it has turned pending. */
export interface HeardStatus {
  /** Null before the view's first report, and once the view has crashed. */
  status: ViewStatus | null;
  /** A load can start and end between two renders, so a reader counts the rounds, not the flips it saw. */
  round: number;
}

/** A store, so each change renders only the parts of the shell that read it, never the canvas. */
export interface HeardStatusStore extends ExternalStore<HeardStatus> {
  /** The view's `onStatusChange`. */
  onStatusChange(status: ViewStatus): void;
  /** Drops the status of a view that reports no more, such as one that crashed. */
  forget(): void;
}

function createHeardStatusStore(): HeardStatusStore {
  const store = createExternalStore<HeardStatus>({ status: null, round: 0 });
  return {
    ...store,
    onStatusChange: (status) => {
      const { status: last, round } = store.get();
      store.set({ status, round: last?.settled && !status.settled ? round + 1 : round });
    },
    forget: () => store.set({ status: null, round: store.get().round }),
  };
}

/** One store for the shell's lifetime. */
export function useHeardStatus(): HeardStatusStore {
  return useState(createHeardStatusStore)[0];
}

/** Whether the view is pending, and its round: what a settle wait reads. */
export function useHeardSettle(store: HeardStatusStore): { isPending: boolean; round: number } {
  const isPending = useExternalStoreSelection(store, (heard) => !heard.status?.settled);
  const round = useExternalStoreSelection(store, (heard) => heard.round);
  return { isPending, round };
}

/** The part of the heard status that `select` picks, read from a context's store. */
export function useHeardSelection<S>(
  store: ExternalStore<HeardStatus>,
  select: (status: ViewStatus | null) => S
): S {
  return useExternalStoreSelection(store, (heard) => select(heard.status));
}

const NO_VIEW: ExternalStore<HeardStatus> = createExternalStore<HeardStatus>({ status: null, round: 0 });

const PreviewViewStatusContext = createContext<ExternalStore<HeardStatus>>(NO_VIEW);
PreviewViewStatusContext.displayName = 'PreviewViewStatusContext';

export const PreviewViewStatusProvider = PreviewViewStatusContext.Provider;

/** The entry of the node at the live path `livePath`: an entry names its node by `get_path`. */
function undrawnNodeAt(undrawn: readonly UndrawnNode[], livePath: string): UndrawnNode | null {
  const path = `${ROOT_WINDOW_PATH}/${livePath}`;
  return undrawn.find((node) => node.path === path) ?? null;
}

/** What the shell's view holds of the node at the live path `livePath` and does not draw, or null. */
export function useUndrawnNode(livePath: string): UndrawnNode | null {
  const store = useContext(PreviewViewStatusContext);
  return useHeardSelection(store, (status) => (status ? undrawnNodeAt(status.undrawn, livePath) : null));
}

/** The count of the view's last settle of `scene`, held while it settles again. Zero with no view. */
export function useHeardScriptedNodeCount(scene: Scene): number {
  const store = useContext(PreviewViewStatusContext);
  const count = useHeardSelection(store, (status) =>
    status ? (status.settled?.scriptedNodeCount ?? null) : 0
  );
  const [held, setHeld] = useState({ scene, count: 0 });
  if (count !== null && (count !== held.count || scene !== held.scene)) setHeld({ scene, count });
  return count ?? (held.scene === scene ? held.count : 0);
}

/** The 3D canvas's freelook, as the shell's view last reported it, or null with none. */
export function useHeardFreelook(): ViewFreelook | null {
  const store = useContext(PreviewViewStatusContext);
  return useHeardSelection(store, (status) => status?.freelook ?? null);
}
