import { defineIndexedFamily } from './indexedFamily.js';

/** Parsed at bone_constraint_3d.cpp:37. */
export const BONE_CONSTRAINT_3D_SETTINGS = defineIndexedFamily({
  owner: 'BoneConstraint3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // bone_constraint_3d.cpp:131
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'bone_constraint_3d.cpp:39' },
});

/** Parsed at aim_modifier_3d.cpp:38. */
export const AIM_MODIFIER_3D_SETTINGS = defineIndexedFamily({
  owner: 'AimModifier3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // bone_constraint_3d.cpp:131
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'aim_modifier_3d.cpp:40' },
});

/** Parsed at convert_transform_modifier_3d.cpp:41. */
export const CONVERT_TRANSFORM_MODIFIER_3D_SETTINGS = defineIndexedFamily({
  owner: 'ConvertTransformModifier3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // bone_constraint_3d.cpp:131
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'convert_transform_modifier_3d.cpp:43' },
});

/** Parsed at copy_transform_modifier_3d.cpp:37. */
export const COPY_TRANSFORM_MODIFIER_3D_SETTINGS = defineIndexedFamily({
  owner: 'CopyTransformModifier3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // bone_constraint_3d.cpp:131
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'copy_transform_modifier_3d.cpp:39' },
});

/** Parsed at chain_ik_3d.cpp:37. */
export const CHAIN_IK_3D_SETTINGS = defineIndexedFamily({
  owner: 'ChainIK3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // ik_modifier_3d.h:98
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'chain_ik_3d.cpp:39' },
});

/** Parsed at iterate_ik_3d.cpp:37. */
export const ITERATE_IK_3D_SETTINGS = defineIndexedFamily({
  owner: 'IterateIK3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // ik_modifier_3d.h:98
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'iterate_ik_3d.cpp:39' },
});

/** Parsed at spline_ik_3d.cpp:37. */
export const SPLINE_IK_3D_SETTINGS = defineIndexedFamily({
  owner: 'SplineIK3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // ik_modifier_3d.h:98
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'spline_ik_3d.cpp:39' },
});

/** Parsed at two_bone_ik_3d.cpp:37. */
export const TWO_BONE_IK_3D_SETTINGS = defineIndexedFamily({
  owner: 'TwoBoneIK3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // ik_modifier_3d.h:98
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'two_bone_ik_3d.cpp:39' },
});

/** Parsed at limit_angular_velocity_modifier_3d.cpp:37. */
export const LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS = defineIndexedFamily({
  owner: 'LimitAngularVelocityModifier3D',
  prefix: 'chains/',
  indexParse: 'to_int',
  // limit_angular_velocity_modifier_3d.cpp:204
  countKey: { key: 'chain_count' },
  outOfBounds: { policy: 'dropped', at: 'limit_angular_velocity_modifier_3d.cpp:39' },
});

/** Parsed at bone_twist_disperser_3d.cpp:37. */
export const BONE_TWIST_DISPERSER_3D_SETTINGS = defineIndexedFamily({
  owner: 'BoneTwistDisperser3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // bone_twist_disperser_3d.cpp:650
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'bone_twist_disperser_3d.cpp:39' },
});

/** Parsed at spring_bone_simulator_3d.cpp:42. */
export const SPRING_BONE_SIMULATOR_3D_SETTINGS = defineIndexedFamily({
  owner: 'SpringBoneSimulator3D',
  prefix: 'settings/',
  indexParse: 'to_int',
  // spring_bone_simulator_3d.cpp:841
  countKey: { key: 'setting_count' },
  outOfBounds: { policy: 'dropped', at: 'spring_bone_simulator_3d.cpp:44' },
});
