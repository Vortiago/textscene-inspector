import { describe, expect, it } from 'vitest';
import { heading, parsedNode } from '../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../parser/TscnParser';
import { layerRawOverride } from '../../../../resources/layerRawOverride';
import './index';
import { parseLookAtModifier3D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseLookAtModifier3D(heading('LookAtModifier3D'), properties);
describe('parseLookAtModifier3D', () => {
  it('uses the stored Godot defaults on both axes', () => {
    const limits = {
      limitAngle: Math.fround(2 * Math.PI),
      dampThreshold: 1,
      positiveLimitAngle: Math.fround(Math.PI),
      positiveDampThreshold: 1,
      negativeLimitAngle: Math.fround(Math.PI),
      negativeDampThreshold: 1,
    };
    expect(parse({})).toMatchObject({
      active: true,
      influence: 1,
      targetNode: '',
      boneName: '',
      bone: -1,
      forwardAxis: 4,
      primaryRotationAxis: 1,
      useSecondaryRotation: true,
      relative: false,
      originFrom: 0,
      originBoneName: '',
      originBone: -1,
      originExternalNode: '',
      originOffset: { x: 0, y: 0, z: 0 },
      originSafeMargin: Math.fround(0.1),
      duration: 0,
      transitionStarted: false,
      transitionType: 0,
      easeType: 0,
      useAngleLimitation: false,
      symmetryLimitation: true,
      primary: limits,
      secondary: limits,
    });
  });
  it('reads every member, including inactive limit and origin groups', () => {
    expect(
      parse({
        active: 'false',
        influence: '0.25',
        target_node: 'NodePath("../../Target")',
        bone_name: '&"b2"',
        bone: '2',
        forward_axis: '1',
        primary_rotation_axis: '2',
        use_secondary_rotation: 'false',
        relative: 'true',
        origin_from: '2',
        origin_bone_name: 'NodePath("b4")',
        origin_bone: '4',
        origin_external_node: '"../../Origin"',
        origin_offset: 'Vector3i(1,2,-3)',
        origin_safe_margin: '0.125',
        duration: '0.5',
        transition_type: '11',
        ease_type: '3',
        use_angle_limitation: 'true',
        symmetry_limitation: 'false',
        primary_limit_angle: '5',
        primary_damp_threshold: '0.25',
        primary_positive_limit_angle: '2',
        primary_positive_damp_threshold: '0.5',
        primary_negative_limit_angle: '1',
        primary_negative_damp_threshold: '0.75',
        secondary_limit_angle: '4',
        secondary_damp_threshold: '0.125',
        secondary_positive_limit_angle: '1.5',
        secondary_positive_damp_threshold: '0.625',
        secondary_negative_limit_angle: '2.5',
        secondary_negative_damp_threshold: '0.875',
      })
    ).toMatchObject({
      active: false,
      influence: 0.25,
      targetNode: '../../Target',
      boneName: 'b2',
      bone: 2,
      forwardAxis: 1,
      primaryRotationAxis: 2,
      useSecondaryRotation: false,
      relative: true,
      originFrom: 2,
      originBoneName: 'b4',
      originBone: 4,
      originExternalNode: '../../Origin',
      originOffset: { x: 1, y: 2, z: -3 },
      originSafeMargin: 0.125,
      duration: 0.5,
      transitionStarted: false,
      transitionType: 11,
      easeType: 3,
      useAngleLimitation: true,
      symmetryLimitation: false,
      primary: {
        limitAngle: 5,
        dampThreshold: 0.25,
        positiveLimitAngle: 2,
        positiveDampThreshold: 0.5,
        negativeLimitAngle: 1,
        negativeDampThreshold: 0.75,
      },
      secondary: {
        limitAngle: 4,
        dampThreshold: 0.125,
        positiveLimitAngle: 1.5,
        positiveDampThreshold: 0.625,
        negativeLimitAngle: 2.5,
        negativeDampThreshold: 0.875,
      },
    });
  });
  it('resets a pending transition on an approximately zero duration write', () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="Mod" type="LookAtModifier3D"]
duration = 1.0
target_node = NodePath("../Target")
duration = 0.000001
duration = 2.0`);
    expect(scene.nodes[0]!.properties).toMatchObject({ duration: 2, transitionStarted: false });
  });
  describe('instance overrides', () => {
    const base = parsedNode(
      { name: 'Mod', type: 'LookAtModifier3D' },
      { target_node: 'NodePath("../../Old")', duration: '0.5' }
    );
    const changeTarget = () => ({
      ...base,
      ...layerRawOverride(base, base, { target_node: 'NodePath("../../Missing")' }),
    });

    it('ignores the held target written again', () => {
      const same = layerRawOverride(base, base, { target_node: 'NodePath("../../Old")' });
      expect(same.properties).toMatchObject({ transitionStarted: false });
    });
    it('starts a transition when the target changes', () => {
      expect(changeTarget().properties).toMatchObject({
        targetNode: '../../Missing',
        duration: 0.5,
        transitionStarted: true,
      });
    });
    it('keeps the pending transition through an unrelated override', () => {
      const instance = changeTarget();
      const kept = layerRawOverride(instance, instance, { origin_safe_margin: '0.2' });
      expect(kept.properties).toMatchObject({ transitionStarted: true });
    });
    it('cancels the transition when an override resets and restores the duration', () => {
      const instance = changeTarget();
      const reset = new TscnParser().parse(`[gd_scene format=3]
[node name="Mod" type="LookAtModifier3D"]
duration = 0.0
duration = 0.5`).nodes[0]!;
      expect(layerRawOverride(instance, instance, reset.rawProperties).properties).toMatchObject({
        duration: 0.5,
        transitionStarted: false,
      });
    });
  });
  it('casts quoted floats before applying target and limit setters', () => {
    expect(
      parse({
        duration: '"0.5"',
        target_node: 'NodePath("../../Target")',
        origin_safe_margin: '"0.15"',
        primary_limit_angle: '"0.25"',
        primary_damp_threshold: '"0.2"',
        secondary_negative_limit_angle: '"1.5"',
        secondary_positive_damp_threshold: '"0.4"',
      })
    ).toMatchObject({
      duration: 0.5,
      transitionStarted: true,
      originSafeMargin: Math.fround(0.15),
      primary: { limitAngle: 0.25, dampThreshold: Math.fround(0.2) },
      secondary: { negativeLimitAngle: 1.5, positiveDampThreshold: Math.fround(0.4) },
    });
  });
  it('keeps the held duration when an override cannot be parsed', () => {
    const base = parsedNode({ name: 'Mod', type: 'LookAtModifier3D' }, { duration: '0.5' });
    expect(layerRawOverride(base, base, { duration: 'float(' }).properties).toMatchObject({ duration: 0.5 });
  });
  it.each([
    ['Vector2(1, 2)', { x: 1, y: 2, z: 0 }],
    ['Vector2i(7, 8)', { x: 7, y: 8, z: 0 }],
    ['Vector4i(3, 4, 5, 6)', { x: 3, y: 4, z: 5 }],
  ])('casts %s to a Vector3 origin offset', (origin_offset, expected) => {
    expect(parse({ origin_offset }).originOffset).toEqual(expected);
  });
  it('uses different casts for bone names and node paths', () => {
    expect(
      parse({
        bone_name: 'NodePath("bone")',
        origin_bone_name: '42',
        target_node: '&"../A"',
        origin_external_node: '"../B"',
      })
    ).toMatchObject({
      boneName: 'bone',
      originBoneName: '42',
      targetNode: '',
      originExternalNode: '../B',
    });
  });
  it('passes numeric strings through integer setters', () => {
    expect(
      parse({
        bone: '"2"',
        forward_axis: '"3"',
        primary_rotation_axis: '"2"',
        origin_from: '"1"',
        origin_bone: '"4"',
        transition_type: '"6"',
        ease_type: '"3"',
      })
    ).toMatchObject({
      bone: 2,
      forwardAxis: 3,
      primaryRotationAxis: 2,
      originFrom: 1,
      originBone: 4,
      transitionType: 6,
      easeType: 3,
    });
  });
  it('uses string emptiness for boolean setters', () => {
    expect(
      parse({
        relative: '"false"',
        use_secondary_rotation: '""',
        use_angle_limitation: '"false"',
        symmetry_limitation: '""',
      })
    ).toMatchObject({
      relative: true,
      useSecondaryRotation: false,
      useAngleLimitation: true,
      symmetryLimitation: false,
    });
  });
  it('retains values outside the inspector hints', () => {
    expect(
      parse({
        primary_limit_angle: '7',
        primary_rotation_axis: '8',
        forward_axis: '9',
        origin_from: '7',
        transition_type: '13',
        ease_type: '5',
      })
    ).toMatchObject({
      primary: { limitAngle: 7 },
      primaryRotationAxis: 8,
      forwardAxis: 9,
      originFrom: 7,
      transitionType: 13,
      easeType: 5,
    });
  });
  it('falls back on malformed literals', () => {
    expect(parse({ origin_offset: 'Vector3(', target_node: 'NodePath(', bone: 'int(' })).toMatchObject({
      originOffset: { x: 0, y: 0, z: 0 },
      targetNode: '',
      bone: -1,
    });
  });
});
