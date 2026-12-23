import { featureOverrides } from '../godot/project/features.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectSettings } from './projectSettingsParser.js';
import { parseOptionalFloat } from './valueParsers.js';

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

// project_settings.cpp:1320, variant_op.cpp:1120
/**
 * `fallback` for no such setting and for a value that no BOOL slot converts.
 *
 * @canonical Read a BOOL project setting, or its default
 */
export function boolSetting(settings: ProjectSettings | null, name: string, fallback: boolean): boolean {
  return boolSlotValue(projectSetting(settings, name)) ?? fallback;
}

/**
 * `fallback` for no such setting and for a value that is no finite number.
 *
 * @canonical Read a FLOAT project setting, or its default
 */
export function realSetting(settings: ProjectSettings | null, name: string, fallback: number): number {
  return parseOptionalFloat(projectSetting(settings, name)) ?? fallback;
}
