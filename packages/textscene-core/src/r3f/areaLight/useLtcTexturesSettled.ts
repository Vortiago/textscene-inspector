/**
 * Loads Godot's LTC tables on the first area light a scene shows: they are the largest data in the
 * webview, and a scene with no area light never reads them.
 */

import { useEffect, useState } from 'react';
import { usePendingWhile } from '../../resources/usePendingWhile.js';
import { warn } from '@textscene/utils/logger';
import type { LtcTextures } from './ltcTextures.js';

/** Written only by `loadLtcTextures`, on its first call. It never clears: a failed import stays failed. */
let ltcTexturesLoad: Promise<void> | null = null;
/** Set by `loadLtcTextures` once the load settles, so a later light waits for nothing. */
let isSettled = false;
/** Written only by `loadLtcTextures`, once the tables load. */
let loadedTextures: LtcTextures | null = null;

function loadLtcTextures(): Promise<void> {
  ltcTexturesLoad ??= import('./ltcTextures.js')
    .then(
      (m) => {
        loadedTextures = m.ltcTextures();
      },
      (error: unknown) => warn(`[useLtcTexturesSettled] Godot's LTC tables failed to load: ${String(error)}`)
    )
    .finally(() => {
      isSettled = true;
    });
  return ltcTexturesLoad;
}

/**
 * Godot's tables once a light has loaded them, null before or after a failed load.
 * @perFrame
 */
export function loadedLtcTextures(): LtcTextures | null {
  return loadedTextures;
}

/** Whether the load of Godot's tables, which the first call starts, has settled: no light draws before. */
export function useLtcTexturesSettled(): boolean {
  const [isLoading, setLoading] = useState(!isSettled);
  useEffect(() => {
    if (isLoading) void loadLtcTextures().then(() => setLoading(false));
  }, [isLoading]);
  usePendingWhile(isLoading);
  return !isLoading;
}
