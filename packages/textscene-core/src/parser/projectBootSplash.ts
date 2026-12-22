import {
  BOOT_SPLASH_DEFAULTS,
  SplashStretchMode,
  stretchModeOfFullsize,
} from '../godot/project/bootSplash.js';
import { enumNamesByValue, type EnumValue } from '../godot/classdb/enumNames.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import type { Rgba } from '../godot/math/math.js';
import { colorOr } from '../utils/colorParser.js';
import { projectSetting } from './projectSetting.js';
import type { ProjectSettings } from './projectSettingsParser.js';
import { enumOr } from './valueParsers.js';

/** What a host draws while a view loads, from the project's `application/boot_splash/*`. */
export interface BootSplash {
  /** sRGB. A zero alpha shows what lies behind the view. */
  color: Rgba;
  /** The image's `res://` path, or null. An empty path shows Godot's own splash, which a host leaves out. */
  image: string | null;
  /** The `SplashStretchMode` name without `SPLASH_STRETCH_MODE_`. */
  stretchMode: keyof typeof SplashStretchMode;
  /** Linear filtering when the image scales, else nearest. */
  usesFilter: boolean;
}

const STRETCH_MODES = Object.values(SplashStretchMode);
const STRETCH_MODE_NAMES = enumNamesByValue(SplashStretchMode) as Readonly<
  Record<number, keyof typeof SplashStretchMode>
>;
const STRETCH_MODE_SETTING = 'application/boot_splash/stretch_mode';

export function projectBootSplash(settings: ProjectSettings | null): BootSplash {
  return {
    color: colorOr(projectSetting(settings, 'application/boot_splash/bg_color'), BOOT_SPLASH_DEFAULTS.color),
    image: splashImage(settings),
    stretchMode: STRETCH_MODE_NAMES[splashStretchMode(settings)]!,
    usesFilter:
      boolSlotValue(projectSetting(settings, 'application/boot_splash/use_filter')) ??
      BOOT_SPLASH_DEFAULTS.usesFilter,
  };
}

function splashImage(settings: ProjectSettings | null): string | null {
  const showsImage =
    boolSlotValue(projectSetting(settings, 'application/boot_splash/show_image')) ??
    BOOT_SPLASH_DEFAULTS.showsImage;
  return (showsImage && projectSetting(settings, 'application/boot_splash/image')?.trim()) || null;
}

function splashStretchMode(settings: ProjectSettings | null): EnumValue<typeof SplashStretchMode> {
  const fullsize = boolSlotValue(projectSetting(settings, 'application/boot_splash/fullsize'));
  const fallback =
    fullsize === undefined || fullsize === null
      ? BOOT_SPLASH_DEFAULTS.stretchMode
      : stretchModeOfFullsize(fullsize);
  return enumOr(
    projectSetting(settings, STRETCH_MODE_SETTING),
    fallback,
    STRETCH_MODES,
    STRETCH_MODE_SETTING
  );
}
