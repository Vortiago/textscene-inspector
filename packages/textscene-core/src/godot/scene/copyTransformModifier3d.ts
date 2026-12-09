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

/** `TransformFlag::ALL` and `AxisFlag::ALL`, all three bits (`copy_transform_modifier_3d.h:40-49`). */
export const COPY_TRANSFORM_ALL_FLAGS = 7;
