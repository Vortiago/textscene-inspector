import type { Transform3D } from '../../../../godot/math/transform3d';
import type { PhysicalBoneJointType as Joint } from '../../../../godot/scene/physicsBody';
import type { Node3DProperties } from '../../../base/node3d/types';
import type { SixDofLimits } from '../joint3d/jointGizmoDrawer';

export type BoneJoint =
  | { type: typeof Joint.NONE | typeof Joint.PIN }
  | { type: typeof Joint.CONE; swing: number; twist: number }
  | { type: typeof Joint.HINGE; enabled: boolean; lower: number; upper: number }
  | { type: typeof Joint.SLIDER; lower: number; upper: number; linearLower: number; linearUpper: number }
  | { type: (typeof Joint)['6DOF']; axes: SixDofLimits };

export interface PhysicalBone3DProperties extends Node3DProperties {
  bone_name: string;
  joint: BoneJoint;
  joint_offset: Transform3D;
  body_offset: Transform3D;
}
