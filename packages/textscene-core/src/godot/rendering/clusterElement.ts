/** The order of the types in `cluster_buffer`, with area lights (4.7.2 cluster_builder_rd.h:150-157). */
export const ClusterElement = {
  OMNI_LIGHT: 0,
  SPOT_LIGHT: 1,
  AREA_LIGHT: 2,
  DECAL: 3,
  REFLECTION_PROBE: 4,
} as const;

/** `WIDE_SPOT_ANGLE_THRESHOLD_DEG` (cluster_builder_rd.h:142): a wider spot cone marks its sphere. */
export const WIDE_SPOT_ANGLE_THRESHOLD_DEG = 60;

/** The sides of Godot's cone mesh, which overfits its cone (cluster_builder_rd.cpp:234-256). */
export const CLUSTER_CONE_SIDES = 16;

/** `cluster_size` as a shift (`cluster_builder_rd.h:196`). */
export const CLUSTER_SIZE_SHIFT = 5;

/** The depth slices of each tile (`cluster_store.glsl:86-104`). */
export const CLUSTER_Z_SLICES = 32;
