import { describe, expect, it } from 'vitest';
import { featureOverrides, storedSettings } from './features';

describe('storedSettings', () => {
  it('keeps the last value of each name', () => {
    expect(
      storedSettings([
        ['a', '1'],
        ['b', '2'],
        ['a', '3'],
      ])
    ).toEqual({ a: '3', b: '2' });
  });

  it('leaves out an erased setting, and puts it last when a later write gives it again', () => {
    const settings = storedSettings([
      ['a', '1'],
      ['b', '2'],
      ['c', '3'],
      ['a', null],
      ['b', null],
      ['a', '4'],
    ]);
    expect(Object.entries(settings)).toEqual([
      ['c', '3'],
      ['a', '4'],
    ]);
  });

  it('puts an override that is written again at its first place', () => {
    const settings = storedSettings([
      ['a.pc', '1'],
      ['a.linux', '2'],
      ['a.pc', null],
      ['a.pc', '3'],
    ]);
    expect(Object.entries(settings)).toEqual([
      ['a.pc', '3'],
      ['a.linux', '2'],
    ]);
  });

  it('adds the custom features of each write', () => {
    const settings = storedSettings([
      ['_custom_features', 'demo'],
      ['_custom_features', null],
      ['_custom_features', 'late'],
    ]);
    expect(settings).toEqual({ _custom_features: 'demo,late' });
  });
});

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
