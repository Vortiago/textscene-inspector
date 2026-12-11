import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';
import { useNodePath } from '../../../r3f/contexts/NodePathContext.js';
import { useLocalScene } from '../../../r3f/useUniqueNames.js';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import type { AnimatedTextureSource } from '../texture2d/types.js';
import type { AnimatedTexturePlayers } from './players.js';

export const AnimatedTextureContext = createContext<AnimatedTexturePlayers | null>(null);

export function useAnimatedTexture(source: AnimatedTextureSource | null, drawBase: boolean) {
  const players = useContext(AnimatedTextureContext);
  const node = useNodePath();
  const localScene = useLocalScene(source?.isLocal ? node : null);
  const player = players && source ? players.player(source, localScene?.path) : null;
  useLayoutEffect(
    () => (player ? players!.retain(player, { drawBase }) : undefined),
    [players, player, drawBase]
  );
  const ready = useSyncExternalStore(player?.subscribe ?? subscribeToNothing, () => player?.ready ?? false);
  return ready ? player : null;
}

export function useDecalAtlasMember(texture: import('three').Texture | null) {
  const players = useContext(AnimatedTextureContext);
  useLayoutEffect(() => (texture && players ? players.holdAtlas(texture) : undefined), [players, texture]);
}
