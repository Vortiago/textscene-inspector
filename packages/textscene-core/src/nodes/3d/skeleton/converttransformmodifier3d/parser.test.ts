import { describe, it, expect } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseConvertTransformModifier3D } from './parser';

const parse = (values: Record<string, string>) =>
  parseConvertTransformModifier3D(heading('ConvertTransformModifier3D'), values).settings;
describe('parseConvertTransformModifier3D', () => {
  it('uses Godot defaults', () => {
    expect(parse({ setting_count: '1' })).toEqual([
      {
        amount: 1,
        applyBoneName: '',
        applyBone: -1,
        referenceBoneName: '',
        referenceBone: -1,
        referenceType: 0,
        referenceNode: '',
        applyTransformMode: 0,
        applyAxis: 0,
        applyRangeMin: 0,
        applyRangeMax: 0,
        referenceTransformMode: 0,
        referenceAxis: 0,
        referenceRangeMin: 0,
        referenceRangeMax: 0,
        relative: true,
        additive: false,
      },
    ]);
  });
  it('keeps both groups separate, reads ignored tails and preserves out-of-range enum values', () => {
    expect(
      parse({
        setting_count: '1',
        'settings/0/apply_bone_name': '"b4"',
        'settings/0/reference_bone_name': '"b2"',
        'settings/0/apply/transform_mode': '2',
        'settings/0/apply/axis': '"1"',
        'settings/0/apply/range_min': '-1',
        'settings/0/apply/range_max/extra': '"0.75"',
        'settings/0/reference/transform_mode': '6',
        'settings/0/reference/axis': '-1',
        'settings/0/reference/range_min': '-2',
        'settings/0/reference/range_max': '4',
        'settings/0/relative': 'false',
        'settings/0/additive': 'true',
      })[0]
    ).toMatchObject({
      applyBoneName: 'b4',
      referenceBoneName: 'b2',
      applyTransformMode: 2,
      applyAxis: 1,
      applyRangeMin: -1,
      applyRangeMax: 0.75,
      referenceTransformMode: 6,
      referenceAxis: -1,
      referenceRangeMin: -2,
      referenceRangeMax: 4,
      relative: false,
      additive: true,
    });
  });
  it('ignores writes before allocation, unknown paths and missing slots', () => {
    expect(
      parse({
        'settings/0/reference/axis': '1',
        setting_count: '1',
        'settings/1/apply/axis': '2',
        'settings/0/unknown/axis': '1',
      })
    ).toEqual(parse({ setting_count: '1' }));
  });
});
