import { describe, expect, it } from 'vitest';
import { DEFAULT_QUALITY } from '@textscene/utils/viewShow';
import { isQualityPreference } from './quality';

describe('stored preview quality', () => {
  it.each([
    { preset: 'Scene defaults' },
    { preset: 'Performance' },
    { preset: 'Balanced', custom: DEFAULT_QUALITY },
    { preset: 'Custom', custom: { ...DEFAULT_QUALITY, renderScale: 0.75, fog: false } },
  ])('accepts %o', (choice) => {
    expect(isQualityPreference(choice)).toBe(true);
  });

  it.each([
    null,
    'Balanced',
    {},
    { preset: 'toString' },
    { preset: 'Custom' },
    { preset: 'Custom', custom: { renderScale: 0.75 } },
    { preset: 'Custom', custom: { ...DEFAULT_QUALITY, renderScale: 0 } },
    { preset: 'Custom', custom: { ...DEFAULT_QUALITY, renderScale: '1' } },
    { preset: 'Custom', custom: { ...DEFAULT_QUALITY, ssao: 'false' } },
    { preset: 'Custom', custom: { ...DEFAULT_QUALITY, unknown: false } },
    { preset: 'Balanced', custom: null },
  ])('rejects %o', (choice) => {
    expect(isQualityPreference(choice)).toBe(false);
  });
});
