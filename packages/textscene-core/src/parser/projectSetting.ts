import { featureOverrides } from '../godot/project/features.js';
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

const overridesOf = perObject(featureOverrides);
