import type { EnumValue } from '../classdb/enumNames.js';

/** `RenderingServer::SplashStretchMode` without `SPLASH_STRETCH_MODE_` (`rendering_server.h:1854-1861`). */
export const SplashStretchMode = {
  DISABLED: 0,
  KEEP: 1,
  KEEP_WIDTH: 2,
  KEEP_HEIGHT: 3,
  COVER: 4,
  IGNORE: 5,
} as const;

/** The `application/boot_splash/*` defaults (`doc/classes/ProjectSettings.xml:295-315`). */
export const BOOT_SPLASH_DEFAULTS = {
  color: { r: 0.14, g: 0.14, b: 0.14, a: 1 },
  showsImage: true,
  stretchMode: SplashStretchMode.KEEP,
  usesFilter: true,
} as const;

/** An old `fullsize` as a stretch mode (`project_settings.cpp:637-639`, `rendering_server.h:1868-1870`). */
export function stretchModeOfFullsize(isFullsize: boolean): EnumValue<typeof SplashStretchMode> {
  return isFullsize ? SplashStretchMode.KEEP : SplashStretchMode.DISABLED;
}
