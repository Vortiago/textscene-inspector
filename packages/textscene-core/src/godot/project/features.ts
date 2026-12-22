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

const CUSTOM_FEATURES = '_custom_features';

/** A setting's full name, its value, null for a Nil, and the text of the value in the file that writes it. */
export type SettingWrite = readonly [name: string, value: string | null, written?: string];

/**
 * An erased setting is absent, and an override keeps its first place (project_settings.cpp:295, :332).
 *
 * @canonical The settings that writes to a project leave, in the order their overrides count
 */
export function storedSettings(writes: Iterable<SettingWrite>): Record<string, string> {
  const values = new Map<string, string | null>();
  for (const [name, value] of writes) {
    if (name === CUSTOM_FEATURES) addCustomFeatures(values, value);
    else if (value !== null || isWrittenOverride(values, name)) values.set(name, value);
    else values.delete(name);
  }
  return Object.fromEntries([...values].flatMap(([name, value]) => (value === null ? [] : [[name, value]])));
}

function isWrittenOverride(values: ReadonlyMap<string, string | null>, name: string): boolean {
  return name.includes('.') && values.has(name);
}

/** A write only adds features, and a null takes none away (project_settings.cpp:308). */
function addCustomFeatures(values: Map<string, string | null>, features: string | null): void {
  if (features === null) return;
  const earlier = values.get(CUSTOM_FEATURES);
  values.set(CUSTOM_FEATURES, earlier === undefined ? features : `${earlier},${features}`);
}

/**
 * By the plain name, the first override in the file whose feature is on (project_settings.cpp:410).
 *
 * @canonical The feature overrides a project's written settings turn on
 */
export function featureOverrides(settings: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
  // project_settings.cpp:308 trims no custom feature, and :325 trims the feature of an override.
  const customFeatures = new Set(settings[CUSTOM_FEATURES]?.split(','));
  const isOn = (feature: string) => EDITOR_RUN_FEATURES.has(feature) || customFeatures.has(feature);

  const overrides = new Map<string, string>();
  for (const [name, value] of Object.entries(settings)) {
    const [plainName, ...features] = name.split('.');
    if (!overrides.has(plainName!) && features.some((feature) => isOn(feature.trim())))
      overrides.set(plainName!, value);
  }
  return overrides;
}
