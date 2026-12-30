import type { AuthoredSky } from '../../resources/sky/types';
import { BackgroundMode } from '../../godot/scene/environment';
import type { EnvironmentLayerProps } from './EnvironmentLayer';

type SkyHolder = Pick<EnvironmentLayerProps, 'settings' | 'sky'>;

/** The sky an Environment shows, lights with or reflects, null for one it only holds. */
export function drawnSkyOf({ settings, sky }: SkyHolder): AuthoredSky | null {
  const isDrawn =
    settings.background.mode === BackgroundMode.BG_SKY || settings.skyAmbient || settings.skyReflection;
  return isDrawn ? sky : null;
}

/** Whether background mode `mode` clears to a colour, which fog then covers. */
export function showsBackgroundColor(mode: number): boolean {
  return mode === BackgroundMode.BG_COLOR || mode === BackgroundMode.BG_CLEAR_COLOR;
}

// render_forward_clustered.cpp:1997
/** The sky whose radiance a render with an Environment steps, as depth fog over a colour does too. */
export function steppedSkyOf(holder: SkyHolder): AuthoredSky | null {
  const { fog, background } = holder.settings;
  return fog && showsBackgroundColor(background.mode) ? holder.sky : drawnSkyOf(holder);
}
