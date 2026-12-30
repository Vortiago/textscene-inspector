import type { AuthoredSky } from '../../resources/sky/types';
import { BackgroundMode } from '../../godot/scene/environment';
import type { EnvironmentLayerProps } from './EnvironmentLayer';

/** The sky an Environment shows, lights with or reflects, null for one it only holds. */
export function drawnSkyOf({
  settings,
  sky,
}: Pick<EnvironmentLayerProps, 'settings' | 'sky'>): AuthoredSky | null {
  if (!sky) return null;
  const isDrawn =
    settings.skyAmbient || settings.skyReflection || settings.background.mode === BackgroundMode.BG_SKY;
  return isDrawn ? sky : null;
}
