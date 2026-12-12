import { describe, it, expect } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../parser/TscnParser';
import { parseTwoBoneIK3D } from './parser';

const parse = (values: Record<string, string>) => parseTwoBoneIK3D(heading('TwoBoneIK3D'), values);

describe('parseTwoBoneIK3D', () => {
  it('starts with no settings', () => {
    expect(parse({})).toMatchObject({ mutableBoneAxes: true, settings: [] });
  });
  it('initializes each slot with Godot defaults', () => {
    expect(parse({ setting_count: '1' }).settings).toEqual([
      {
        targetNode: '',
        poleNode: '',
        rootBoneName: '',
        rootBone: -1,
        middleBoneName: '',
        middleBone: -1,
        poleDirection: 0,
        poleDirectionVector: { x: 0, y: 0, z: 0 },
        endBoneName: '',
        endBone: -1,
        useVirtualEnd: false,
        extendEndBone: false,
        endBoneDirection: 6,
        endBoneLength: 0,
      },
    ]);
  });
  it('reads all flat and nested leaves with Variant casts in write order', () => {
    const parsed = parse({
      mutable_bone_axes: 'false',
      setting_count: '2',
      'settings/1/target_node': 'NodePath("../../Target")',
      'settings/1/pole_node': '"../../Pole"',
      'settings/1/root_bone_name': '"a"',
      'settings/1/root_bone': '2',
      'settings/1/middle_bone_name': '&"b"',
      'settings/1/middle_bone': '3',
      'settings/1/pole_direction': '7',
      'settings/1/pole_direction_vector': 'Vector3(0, 2, 1)',
      'settings/1/end_bone_name': '"c"',
      'settings/1/end_bone': '4',
      'settings/1/use_virtual_end': 'true',
      'settings/1/extend_end_bone': 'false',
      'settings/01/end_bone/direction': '3',
      'settings/1/end_bone/length': '0.5',
    });
    expect(parsed.mutableBoneAxes).toBe(false);
    expect(parsed.settings[1]).toEqual({
      targetNode: '../../Target',
      poleNode: '../../Pole',
      rootBoneName: 'a',
      rootBone: 2,
      middleBoneName: 'b',
      middleBone: 3,
      poleDirection: 7,
      poleDirectionVector: { x: 0, y: 2, z: 1 },
      endBoneName: 'c',
      endBone: 4,
      useVirtualEnd: true,
      extendEndBone: false,
      endBoneDirection: 3,
      endBoneLength: 0.5,
    });
  });
  it.each(['end_bone/', 'end_bone//extra'])('reads %s as the bone index', (leaf) => {
    expect(
      parse({
        setting_count: '1',
        [`settings/0/${leaf}`]: '5',
        'settings/0/end_bone/unknown': '3',
      }).settings[0]?.endBone
    ).toBe(5);
  });
  it('casts a quoted virtual length to float32', () => {
    const parsed = parse({ setting_count: '1', 'settings/0/end_bone/length': '"0.4"' });
    expect(parsed.settings[0]?.endBoneLength).toBe(Math.fround(0.4));
  });
  it('casts a custom pole vector to Vector3', () => {
    expect(
      parse({
        setting_count: '1',
        'settings/0/pole_direction': '7',
        'settings/0/pole_direction_vector': 'Vector2i(3, 4)',
      }).settings[0]
    ).toMatchObject({ poleDirectionVector: { x: 3, y: 4, z: 0 } });
  });
  it('ignores a vector written before custom direction', () => {
    expect(
      parse({
        setting_count: '1',
        'settings/0/pole_direction_vector': 'Vector3(1, 0, 0)',
        'settings/0/pole_direction': '7',
      }).settings[0]
    ).toMatchObject({ poleDirectionVector: { x: 0, y: 0, z: 0 } });
  });
  it('enables extension on a virtual end', () => {
    const parsed = parse({ setting_count: '1', 'settings/0/use_virtual_end': 'true' });
    expect(parsed.settings[0]?.extendEndBone).toBe(true);
  });
  it('rejects missing slots', () => {
    expect(parse({ setting_count: '-1', 'settings/0/root_bone': '1' }).settings).toEqual([]);
  });
  it('discards removed settings', () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="IK" type="TwoBoneIK3D"]
setting_count = 1
settings/0/root_bone = 3
setting_count = 0
settings/0/middle_bone = 4
setting_count = 1
settings/0/end_bone = 5`);
    expect(scene.nodes[0]!.properties).toMatchObject({
      settings: [{ rootBone: -1, middleBone: -1, endBone: 5 }],
    });
  });
});
