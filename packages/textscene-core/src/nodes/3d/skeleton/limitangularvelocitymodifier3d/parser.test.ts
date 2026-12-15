import { describe, expect, it } from 'vitest';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { overlayPropertyWrites } from '../../../../parser/overridePropertyWrites';
import { TscnParser } from '../../../../parser/TscnParser';
import { flatten, heading } from '../../../../parser/testing/parserKit';
import { parseLimitAngularVelocityModifier3D } from './parser';

const type = 'LimitAngularVelocityModifier3D';
function parse(properties: Record<string, string>) {
  return parseLimitAngularVelocityModifier3D(heading(type, { name: 'Limit' }), properties);
}

describe('parseLimitAngularVelocityModifier3D', () => {
  it('starts active with one turn per second and no chains', () => {
    expect(parse({})).toMatchObject({
      active: true,
      influence: 1,
      max_angular_velocity: Math.fround(2 * Math.PI),
      exclude: false,
      chains: [],
    });
    expect(parse({ chain_count: '1' })).toMatchObject({ chain_count: 1, chains: [] });
  });
  it('stores only written chains in numeric order and discards truncated entries', () => {
    const raw = {
      chain_count: '2147483647',
      'chains/2147483646/root_bone': '2',
      'chains/1/end_bone': '3',
      'chains/2147483647/root_bone': '4',
    };
    expect(parse(raw)).toMatchObject({
      chain_count: 2147483647,
      chains: [
        { index: 1, rootBone: -1, endBone: 3, rootBoneName: '', endBoneName: '' },
        { index: 2147483646, rootBone: 2, endBone: -1 },
      ],
    });
    const reduced = overlayPropertyWrites(raw, { chain_count: '2' });
    expect(parse(overlayPropertyWrites(reduced, { chain_count: '2147483647' })).chains).toHaveLength(1);
  });
  it('reads the stored radians, names, indices and exclusion in the fixture', () => {
    const scene = new TscnParser().parse(readFixture('unit-limit-angular-velocity-modifier-3d.tscn'));
    expect(flatten(scene).find((node) => node.type === type)?.properties).toMatchObject({
      max_angular_velocity: Math.fround(3.1415927),
      exclude: true,
      chains: [{ rootBoneName: 'UpperArm.L', endBoneName: 'UpperArm.L', rootBone: -1, endBone: -1 }],
    });
  });
  it('resizes in file order, drops writes outside the array and keeps negative velocities', () => {
    const parsed = parse({
      active: 'false',
      influence: '0.25',
      max_angular_velocity: '-1',
      'chains/0/root_bone_name': '"early"',
      chain_count: '1',
      'chains/zero/root_bone': '2',
      'chains/0/end_bone': '3',
      'chains/1/end_bone': '4',
    });
    expect(parsed).toMatchObject({
      active: false,
      influence: 0.25,
      max_angular_velocity: -1,
      chains: [{ rootBoneName: '', endBoneName: '', rootBone: 2, endBone: 3 }],
    });
    expect(parse({ chain_count: '-1' }).chains).toEqual([]);
  });
});
