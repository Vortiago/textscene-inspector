/** The rows of one bone's 3x4 transform in `bone_transforms.data` (`skeleton.glsl:224`). */
export const BONE_ROWS = 3;

/** `has_normal` (`skeleton.glsl:40`) as 1 or 0, then three rows a bone (`skeleton.glsl:30-33`). */
export const SKELETON_MEMBERS = [
  { name: 'has_normal', type: 'float' },
  { name: 'data', type: 'vec4', isRuntimeSized: true },
] as const;
