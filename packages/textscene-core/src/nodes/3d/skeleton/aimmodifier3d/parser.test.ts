import { describe, it, expect } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../parser/TscnParser';
import { parseAimModifier3D } from './parser';

const parse = (values: Record<string, string>) =>
  parseAimModifier3D(heading('AimModifier3D'), values).settings;
describe('parseAimModifier3D', () => {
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
        forwardAxis: 2,
        useEuler: false,
        primaryRotationAxis: 0,
        useSecondaryRotation: true,
        relative: true,
      },
    ]);
  });
  it('reads all leaves through Variant casts and retains unclamped axes', () => {
    expect(
      parse({
        setting_count: '1',
        'settings/0/apply_bone_name': 'NodePath("b3")',
        'settings/0/apply_bone': '4',
        'settings/0/reference_bone_name': '&"b2"',
        'settings/0/reference_bone': '2',
        'settings/0/reference_type': '1',
        'settings/0/reference_node': 'NodePath("../../Target")',
        'settings/0/amount': '"0.5"',
        'settings/0/forward_axis': '"8"',
        'settings/0/use_euler': '"false"',
        'settings/0/primary_rotation_axis': '-2',
        'settings/0/use_secondary_rotation': 'false',
        'settings/0/relative': 'false',
      })
    ).toEqual([
      {
        amount: 0.5,
        applyBoneName: 'b3',
        applyBone: 4,
        referenceBoneName: 'b2',
        referenceBone: 2,
        referenceType: 1,
        referenceNode: '../../Target',
        forwardAxis: 8,
        useEuler: true,
        primaryRotationAxis: -2,
        useSecondaryRotation: false,
        relative: false,
      },
    ]);
  });
  it('forgets a removed setting even when a later setter recreates it', () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="Aim" type="AimModifier3D"]
setting_count = 1
settings/0/forward_axis = 4
setting_count = 0
setting_count = 1
settings/0/relative = false`);
    expect(scene.nodes[0]!.properties).toMatchObject({ settings: [{ forwardAxis: 2, relative: false }] });
  });
  it('refuses missing slots', () =>
    expect(parse({ 'settings/0/forward_axis': '4', setting_count: '-1' })).toEqual([]));
});
