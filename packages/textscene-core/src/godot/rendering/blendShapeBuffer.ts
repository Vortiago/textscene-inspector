/** The `Params` the blend reads (`skeleton.glsl:39-51`) as floats, then `blend_shape_weights` (`:14-17`). */
export const BLEND_SHAPE_WEIGHT_MEMBERS = [
  { name: 'blend_shape_count', type: 'float' },
  { name: 'vertex_count', type: 'float' },
  { name: 'has_normal', type: 'float' },
  { name: 'has_tangent', type: 'float' },
  { name: 'data', type: 'float', isRuntimeSized: true },
] as const;

/** `src_blend_shapes` (`skeleton.glsl:29-32`): each shape's vertices, then its normals and tangents, a texel each. */
export const BLEND_SHAPE_MEMBERS = [{ name: 'data', type: 'vec4', isRuntimeSized: true }] as const;

/** A shape of a weight this small adds nothing (`skeleton.glsl:217`). */
export const BLEND_SHAPE_MIN_WEIGHT = 0.0001;

/** GLES3 skips a blend pass of a weight `is_zero_approx` holds zero (`mesh_storage.cpp:1450-1455`). */
export const GLES3_ZERO_WEIGHT = 0.00001;

/** A 16-bit snorm lane's largest value: GLES3 stores the running normal in two (`skeleton.glsl:142-144`). */
export const SNORM16_MAX = 32767;
