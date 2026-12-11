import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import type { PhysicalBone3DProperties } from './types';
import { DEFAULT_SIX_DOF_AXIS } from '../joint3d/jointVertices.testkit';

function parse(lines: string) {
  const content = '[gd_scene format=3]\n[node name="Bone" type="PhysicalBone3D"]\n' + lines + '\n';
  return new TscnParser().parse(content).nodes[0]!.properties as PhysicalBone3DProperties;
}

describe('PhysicalBone3D joint data', () => {
  it('starts each joint with the defaults of its type', () => {
    expect(parse('').joint).toEqual({ type: 0 });
    expect(parse('joint_type = 1').joint).toEqual({ type: 1 });
    expect(parse('joint_type = 2').joint).toEqual({
      type: 2,
      swing: Math.fround(Math.PI / 4),
      twist: Math.fround(Math.PI),
    });
    expect(parse('joint_type = 3').joint).toEqual({
      type: 3,
      enabled: false,
      lower: Math.fround(-Math.PI / 2),
      upper: Math.fround(Math.PI / 2),
    });
    expect(parse('joint_type = 4').joint).toEqual({
      type: 4,
      lower: 0,
      upper: 0,
      linearLower: -1,
      linearUpper: 1,
    });
    expect(parse('joint_type = 5').joint).toEqual({ type: 5, axes: Array(3).fill(DEFAULT_SIX_DOF_AXIS) });
  });
  it('drops early keys and resets only on a change of type', () => {
    const lines =
      'joint_constraints/twist_span = 10\njoint_type = 2\njoint_constraints/swing_span = 30\njoint_type = 2';
    expect(parse(lines).joint).toEqual({
      type: 2,
      swing: Math.fround(Math.PI / 6),
      twist: Math.fround(Math.PI),
    });
    expect(parse(lines + '\njoint_type = 1\njoint_type = 2').joint).toEqual(parse('joint_type = 2').joint);
  });
  it('converts angular limits and keeps distances', () => {
    const limits =
      '\njoint_constraints/angular_limit_lower = -60\njoint_constraints/angular_limit_upper = 30';
    const angles = { lower: Math.fround(-Math.PI / 3), upper: Math.fround(Math.PI / 6) };
    expect(
      parse('joint_type = 3' + limits + '\njoint_constraints/angular_limit_enabled = true').joint
    ).toEqual({ type: 3, ...angles, enabled: true });
    expect(
      parse(
        'joint_type = 4' +
          limits +
          '\njoint_constraints/linear_limit_lower = -3\njoint_constraints/linear_limit_upper = 4'
      ).joint
    ).toEqual({ type: 4, ...angles, linearLower: -3, linearUpper: 4 });
  });
  it('keeps the limits and flags of the three axes separate', () => {
    expect(
      parse(`joint_type = 5
joint_constraints/x/linear_limit_enabled = false
joint_constraints/x/linear_limit_lower = -2
joint_constraints/y/angular_limit_enabled = false
joint_constraints/y/linear_limit_upper = 4
joint_constraints/z/angular_limit_lower = -30
joint_constraints/z/angular_limit_upper = 45`).joint
    ).toEqual({
      type: 5,
      axes: [
        { ...DEFAULT_SIX_DOF_AXIS, linearEnabled: false, linearLower: -2 },
        { ...DEFAULT_SIX_DOF_AXIS, angularEnabled: false, linearUpper: 4 },
        {
          ...DEFAULT_SIX_DOF_AXIS,
          angularLower: Math.fround(-Math.PI / 6),
          angularUpper: Math.fround(Math.PI / 4),
        },
      ],
    });
  });
  it('replaces the basis in radians while retaining scale and translation', () => {
    const offset = 'joint_offset = Transform3D(2,0,0,0,3,0,0,0,4,5,6,7)';
    const rotation = 'joint_rotation = Vector3(0,0,1.57079632679)';
    const bone = parse('bone_name = &"lower"\n' + offset + '\n' + rotation);
    expect(bone.bone_name).toBe('lower');
    expect(bone.joint_offset.origin).toEqual({ x: 5, y: 6, z: 7 });
    expect(bone.joint_offset.basis_x.y).toBeCloseTo(-3);
    expect(bone.joint_offset.basis_y.x).toBeCloseTo(2);
    expect(parse(rotation + '\n' + offset).joint_offset.basis_x.x).toBe(2);
  });
  it.each([
    ['NodePath("lower")', 'lower'],
    ['@"upper"', 'upper'],
    ['42', '42'],
    ['&"thigh.l"', 'thigh.l'],
  ])('reads bone_name = %s through the dynamic string setter', (value, name) => {
    expect(parse('bone_name = ' + value).bone_name).toBe(name);
  });
  it.each([
    ['Transform2D(1,0,0,1,2,3)', [1, 0, 0], [2, 3, 0]],
    ['Transform2D(0,1,-1,0,2,3)', [0, -1, 0], [2, 3, 0]],
    ['Basis(2,0,0,0,3,0,0,0,4)', [2, 0, 0], [0, 0, 0]],
    ['Quaternion(0,0,1,0)', [-1, 0, 0], [0, 0, 0]],
    ['Projection(1,2,3,0,4,5,6,0,7,8,9,0,10,11,12,1)', [1, 4, 7], [10, 11, 12]],
  ] as const)('accepts %s for either offset', (raw, [xx, xy, xz], [x, y, z]) => {
    const bone = parse('joint_offset = ' + raw + '\nbody_offset = ' + raw);
    expect(bone.body_offset).toEqual(bone.joint_offset);
    expect(bone.joint_offset.basis_x).toEqual({ x: xx, y: xy, z: xz });
    expect(bone.joint_offset.origin).toEqual({ x, y, z });
  });
  it('keeps the preceding offset for a value outside the strict transform conversions', () => {
    const bone = parse('joint_offset = Transform2D(1,0,0,1,2,3)\njoint_offset = Vector3(1,2,3)');
    expect(bone.joint_offset.origin).toEqual({ x: 2, y: 3, z: 0 });
  });
  it('resets the cone when a later joint type casts to zero', () => {
    const bone = parse('joint_type = 2\njoint_constraints/swing_span = 30\njoint_type = "x"');
    expect(bone.joint).toEqual({ type: 0 });
  });
  const turned = 'joint_offset = Transform3D(0,-1,0,1,0,0,0,0,1,0,0,0)\n';
  it('resets the existing basis when the rotation casts to a zero vector', () => {
    const bone = parse(turned + 'joint_rotation = 42');
    expect(bone.joint_offset).toEqual(parse('').joint_offset);
  });
  it('replaces the existing basis with the integer vector rotation in radians', () => {
    const bone = parse(turned + 'joint_rotation = Vector3i(0,0,1)');
    expect(bone.joint_offset.basis_x.x).toBeCloseTo(Math.cos(1));
    expect(bone.joint_offset.basis_x.y).toBeCloseTo(-Math.sin(1));
    expect(bone.joint_offset.basis_y.x).toBeCloseTo(Math.sin(1));
  });
  it('leaves unknown types inert', () => {
    expect(parse('joint_type = 99').joint).toEqual({ type: 0 });
  });
  it('casts dynamic values before converting angles and storing distances', () => {
    expect(
      parse('joint_type = 2\njoint_constraints/swing_span = "30"\njoint_constraints/twist_span = "bad"').joint
    ).toEqual({ type: 2, swing: Math.fround(Math.PI / 6), twist: 0 });
    expect(parse('joint_type = 4\njoint_constraints/linear_limit_upper = "2.3"').joint).toMatchObject({
      linearUpper: Math.fround(2.3),
    });
  });
  it('booleanizes dynamic flags including nonempty strings and empty arrays', () => {
    expect(parse('joint_type = 3\njoint_constraints/angular_limit_enabled = "false"').joint).toMatchObject({
      enabled: true,
    });
    expect(
      parse(
        'joint_type = 5\njoint_constraints/x/linear_limit_enabled = []\njoint_constraints/x/angular_limit_enabled = ""'
      ).joint
    ).toMatchObject({ axes: [{ linearEnabled: false, angularEnabled: false }, {}, {}] });
  });
  it('uses the axis and leaf slices of a 6DOF key and matches flat keys in full', () => {
    expect(
      parse(
        'joint_type = 5\njoint_constraints/x/linear_limit_upper = 1\njoint_constraints/x/linear_limit_upper/extra = 2'
      ).joint
    ).toMatchObject({ axes: [{ linearUpper: 2 }, {}, {}] });
    expect(parse('joint_type = 4\njoint_constraints/linear_limit_upper/extra = 2').joint).toMatchObject({
      linearUpper: 1,
    });
  });
});
