/** `TransformFlag` (`copy_transform_modifier_3d.h:40-42`, `retarget_modifier_3d.h:41-43`), `ALL` left out. */
export const TransformFlag = {
  POSITION: 1,
  ROTATION: 2,
  SCALE: 4,
} as const;

/** `CopyTransformModifier3D::AxisFlag` (`copy_transform_modifier_3d.h:47-49`), `AXIS_FLAG_ALL` left out. */
export const AxisFlag = {
  X: 1,
  Y: 2,
  Z: 4,
} as const;

/** `TRANSFORM_FLAG_ALL` (`copy_transform_modifier_3d.h:43`). */
export const TRANSFORM_FLAG_ALL = TransformFlag.POSITION | TransformFlag.ROTATION | TransformFlag.SCALE;

/** `AXIS_FLAG_ALL` (`copy_transform_modifier_3d.h:50`). */
export const AXIS_FLAG_ALL = AxisFlag.X | AxisFlag.Y | AxisFlag.Z;
