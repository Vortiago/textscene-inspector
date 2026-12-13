/** Godot 4.6.3's Node3D facts a scene's properties carry. */

import { enumNamesByValue, pascalCaseLabel, relabelEnumNames } from '../classdb/enumNames.js';
import { EulerOrder } from '../math/euler.js';

/** `Node3D::RotationEditMode` (`scene/3d/node_3d.h:62-66`). */
const RotationEditMode = {
  EULER: 0,
  QUATERNION: 1,
  BASIS: 2,
} as const;

/** Each Euler order by its integer, spelled as its axes (`node_3d.cpp:1533`). */
export const NODE_3D_ROTATION_ORDER_NAMES = enumNamesByValue(EulerOrder);

/** Each edit mode by its integer, spelled as the inspector hint prints it (`node_3d.cpp:1532`). */
export const NODE_3D_ROTATION_EDIT_MODE_NAMES = relabelEnumNames(
  enumNamesByValue(RotationEditMode),
  pascalCaseLabel
);

// node_3d.cpp:1524-1539
export const NODE_3D_UNSTORED_POSE_KEYS = [
  'global_transform',
  'position',
  'rotation',
  'rotation_degrees',
  'quaternion',
  'basis',
  'scale',
  'global_position',
  'global_basis',
  'global_rotation',
  'global_rotation_degrees',
] as const;
