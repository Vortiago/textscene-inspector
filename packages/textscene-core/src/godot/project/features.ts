/** `OS.has_feature` in a game the desktop editor runs, on Linux (os.cpp:466, os_linuxbsd.cpp:572). */
const EDITOR_RUN_FEATURES: ReadonlySet<string> = new Set([
  'linux',
  'linuxbsd',
  'pc',
  'x86_64',
  'x86',
  '64',
  'single',
  'debug',
  'editor',
  'editor_runtime',
  'threads',
  'system_fonts',
  's3tc',
  'bptc',
  'rgtc',
]);

/**
 * By the plain name, the first override in the file whose feature is on (project_settings.cpp:410).
 *
 * @canonical The feature overrides a project's written settings turn on
 */
export function featureOverrides(settings: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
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
}
