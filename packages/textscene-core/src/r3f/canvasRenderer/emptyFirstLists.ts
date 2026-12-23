import type { RootState } from '@react-three/fiber';

/** fiber's store keeps its first state for good, and a removal leaves that state's lists their nodes. */
export function emptyFirstLists({ get }: Pick<RootState, 'get'>): void {
  const { internal } = get();
  internal.interaction = internal.interaction.splice(0);
  internal.subscribers = internal.subscribers.splice(0);
}
