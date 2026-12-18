import { describe, expect, it } from 'vitest';
import type { IndexedFamily } from './indexedFamily.js';
import * as declarations from './skeletonModifierFamilies.js';

/** The engine lines of each family, read in the Godot 4.6.3 source. */
const ENGINE_ROWS: readonly IndexedFamily[] = [
  {
    owner: 'BoneConstraint3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'bone_constraint_3d.cpp:39' },
  },
  {
    owner: 'AimModifier3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'aim_modifier_3d.cpp:40' },
  },
  {
    owner: 'ConvertTransformModifier3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'convert_transform_modifier_3d.cpp:43' },
  },
  {
    owner: 'CopyTransformModifier3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'copy_transform_modifier_3d.cpp:39' },
  },
  {
    owner: 'ChainIK3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'chain_ik_3d.cpp:39' },
  },
  {
    owner: 'IterateIK3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'iterate_ik_3d.cpp:39' },
  },
  {
    owner: 'SplineIK3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'spline_ik_3d.cpp:39' },
  },
  {
    owner: 'TwoBoneIK3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'two_bone_ik_3d.cpp:39' },
  },
  {
    owner: 'LimitAngularVelocityModifier3D',
    prefix: 'chains/',
    indexParse: 'to_int',
    countKey: { key: 'chain_count' },
    outOfBounds: { policy: 'dropped', at: 'limit_angular_velocity_modifier_3d.cpp:39' },
  },
  {
    owner: 'BoneTwistDisperser3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'bone_twist_disperser_3d.cpp:39' },
  },
  {
    owner: 'SpringBoneSimulator3D',
    prefix: 'settings/',
    indexParse: 'to_int',
    countKey: { key: 'setting_count' },
    outOfBounds: { policy: 'dropped', at: 'spring_bone_simulator_3d.cpp:44' },
  },
];

const declared: IndexedFamily[] = Object.values(declarations);

describe('the SkeletonModifier3D indexed families', () => {
  it.each(ENGINE_ROWS)('declares $owner $prefix as the engine states it', (row) => {
    expect(declared).toContainEqual(row);
  });

  it('declares no family the engine table leaves out', () => {
    expect(declared).toHaveLength(ENGINE_ROWS.length);
  });
});
