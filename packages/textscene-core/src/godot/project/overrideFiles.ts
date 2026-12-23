const DISABLE_OVERRIDE_FILES = 'application/config/disable_project_settings_override';
const NAMED_OVERRIDE_FILE = 'application/config/project_settings_override';

export const OVERRIDE_FILE_PATH = 'res://override.cfg';

/** How a caller holds the settings `T` that its project has loaded so far. */
export interface SettingsLoader<T> {
  /** The setting as `GLOBAL_GET` reads it, or undefined for none. */
  read(loaded: T, name: string): string | undefined;
  /** The setting as `bool(GLOBAL_GET())` reads it, false for none. */
  isOn(loaded: T, name: string): boolean;
  /** `loaded` itself where the file is missing. A relative `path` starts at the root of the project. */
  loadOver(loaded: T, path: string): Promise<T>;
}

/**
 * main.cpp:2056
 *
 * @canonical A project's settings under its override files, as only a game loads them
 */
export async function underOverrideFiles<T>(project: T, loader: SettingsLoader<T>): Promise<T> {
  if (loader.isOn(project, DISABLE_OVERRIDE_FILES)) return project;
  const loaded = await loader.loadOver(project, OVERRIDE_FILE_PATH); // project_settings.cpp:829
  if (loader.isOn(loaded, DISABLE_OVERRIDE_FILES)) return loaded;
  const named = loader.read(loaded, NAMED_OVERRIDE_FILE);
  return named ? loader.loadOver(loaded, named) : loaded; // project_settings.cpp:872
}
