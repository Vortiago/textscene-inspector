import { describe, expect, it } from 'vitest';
import { materialShaderKey } from './materialShaderKey';

describe('materialShaderKey', () => {
  const keyOf = (properties: Record<string, string>, type = 'StandardMaterial3D') =>
    materialShaderKey(type, properties);

  it('is one key for two materials that differ only in albedo_color', () => {
    expect(keyOf({ albedo_color: 'Color(1, 0, 0, 1)' })).toBe(keyOf({ albedo_color: 'Color(0, 0, 1, 1)' }));
  });

  it('is one key for a value written and the default it equals', () => {
    expect(keyOf({ shading_mode: '1', cull_mode: '0' })).toBe(keyOf({}));
  });

  it.each([
    ['shading_mode', '0'],
    ['cull_mode', '2'],
    ['transparency', '1'],
    ['emission_enabled', 'true'],
    ['no_depth_test', 'true'],
    ['grow', 'true'],
  ])('is another key when %s is %s', (property, value) => {
    expect(keyOf({ [property]: value })).not.toBe(keyOf({}));
  });

  it('is another key for an ORMMaterial3D', () => {
    expect(keyOf({}, 'ORMMaterial3D')).not.toBe(keyOf({}));
  });
});
