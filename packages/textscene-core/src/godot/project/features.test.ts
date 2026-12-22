import { describe, expect, it } from 'vitest';
import { featureOverrides } from './features';

describe('featureOverrides', () => {
  it('gives the first override in the file whose feature is on, by the plain name', () => {
    const overrides = featureOverrides({ 'a/b': '1', 'a/b.web': '2', 'a/b.pc': '3', 'a/b.linuxbsd': '4' });
    expect([...overrides]).toEqual([['a/b', '3']]);
  });

  it('gives an override for each feature that _custom_features names', () => {
    expect(featureOverrides({ _custom_features: 'demo,late', 'a.late': '2' }).get('a')).toBe('2');
  });

  it('is empty when no written name has a feature that is on', () => {
    expect(featureOverrides({ a: '1', 'a.mobile': '2' }).size).toBe(0);
  });
});
