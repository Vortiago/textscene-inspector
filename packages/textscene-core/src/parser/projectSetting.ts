import { EDITOR_RUN_FEATURES } from '../godot/project/features.js';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectSettings } from './projectSettingsParser.js';

/**
 * A setting as `GLOBAL_GET` reads it, or undefined where the file names none (project_settings.cpp:410).
 *
 * @canonical Read a project setting through its feature overrides
 */
export function projectSetting(settings: ProjectSettings | null, name: string): string | undefined {
  if (!settings) return undefined;
  return overridesOf(settings).get(name) ?? settings[name];
}

/** The first override in the file whose feature is on, by the plain name of its setting. */
const overridesOf = perObject((settings: ProjectSettings): ReadonlyMap<string, string> => {
  // project_settings.cpp:308 trims no custom feature, and :325 trims the feature of an override.
  const customFeatures = new Set(settings['_custom_features']?.split(','));
  const isOn = (feature: string) => EDITOR_RUN_FEATURES.has(feature) || customFeatures.has(feature);

  const overrides = new Map<string, string>();
  for (const [name, value] of Object.entries(settings)) {
    const [plainName, ...features] = name.split('.');
    if (!overrides.has(plainName!) && features.some((feature) => isOn(feature.trim())))
      overrides.set(plainName!, value);
  }
  return overrides;
});
