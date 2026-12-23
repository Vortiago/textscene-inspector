import { useEffect } from 'react';
import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import type { Scene } from '../scene/openScene.js';

/** Written only by {@link useRunningGame}: how many In-game views show the scene. */
export const runningGamesOf = perObject((_scene: Scene) => createExternalStore(0));

/**
 * Counts no game without a scene.
 *
 * @canonical Have a scene answer under the settings of the game while an In-game view shows it
 */
export function useRunningGame(scene: Scene | null | undefined): void {
  useEffect(() => {
    if (!scene) return undefined;
    const games = runningGamesOf(scene);
    games.set(games.get() + 1);
    return () => games.set(games.get() - 1);
  }, [scene]);
}
