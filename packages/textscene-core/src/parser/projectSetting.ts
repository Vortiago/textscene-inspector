import { featureOverrides } from '../godot/project/features.js';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectSettings } from './projectSettingsParser.js';

// `GLOBAL_GET` project_settings.cpp:410
/**
 * Undefined where the file names no such setting.
 *
 * @canonical Read a project setting through its feature overrides
 */
export function projectSetting(settings: ProjectSettings | null, name: string): string | undefined {
  if (!settings) return undefined;
  return overridesOf(settings).get(name) ?? settings[name];
}

const overridesOf = perObject(featureOverrides);
