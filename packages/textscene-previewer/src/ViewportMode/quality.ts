import { DEFAULT_QUALITY, type ViewQuality } from '@textscene/utils/viewShow';

const PRESETS = {
  'Scene defaults': DEFAULT_QUALITY,
  Balanced: { ...DEFAULT_QUALITY, renderScale: 0.75, ssil: false, ssr: false, dof: false },
  Performance: {
    renderScale: 0.5,
    shadows: false,
    fog: false,
    ssao: false,
    ssil: false,
    ssr: false,
    glow: false,
    dof: false,
    autoExposure: false,
    particles: false,
  },
} satisfies Record<string, ViewQuality>;

export const RENDER_SCALES = [1, 0.75, 0.5];
export const QUALITY_STORAGE_KEY = 'tsi.previewQuality';

// Keep Custom when switching to Scene defaults to compare the two.
export type QualityPreference =
  { preset: keyof typeof PRESETS; custom?: ViewQuality } | { preset: 'Custom'; custom: ViewQuality };

const SCENE_DEFAULTS: QualityPreference = { preset: 'Scene defaults' };
const WITHOUT_FOG: QualityPreference = { preset: 'Custom', custom: { ...DEFAULT_QUALITY, fog: false } };

export function legacyQuality(fog: boolean): QualityPreference {
  return fog ? SCENE_DEFAULTS : WITHOUT_FOG;
}

export function viewQuality(choice: QualityPreference): ViewQuality {
  return choice.preset === 'Custom' ? choice.custom : PRESETS[choice.preset];
}

function isCustomQuality(value: unknown): value is ViewQuality {
  if (value === null || typeof value !== 'object') return false;
  const entries = Object.entries(value);
  return (
    entries.length === Object.keys(DEFAULT_QUALITY).length &&
    entries.every(([key, setting]) =>
      key === 'renderScale'
        ? RENDER_SCALES.includes(setting)
        : Object.hasOwn(DEFAULT_QUALITY, key) && typeof setting === 'boolean'
    )
  );
}

export function isQualityPreference(value: unknown): value is QualityPreference {
  if (!value || typeof value !== 'object' || !('preset' in value)) return false;
  if ('custom' in value && !isCustomQuality(value.custom)) return false;
  if (value.preset === 'Custom') return 'custom' in value;
  return typeof value.preset === 'string' && Object.hasOwn(PRESETS, value.preset);
}
