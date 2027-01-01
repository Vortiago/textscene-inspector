import type { Quaternion } from '../../../../godot/math/quaternion';
import type { Vector3 } from '../../../../godot/math/vector';
import type { Node3DProperties } from '../../../base/node3d/types';

export interface SpringBoneCollision3DProperties extends Node3DProperties {
  boneName: string;
  bone: number;
  positionOffset: Vector3;
  rotationOffset: Quaternion;
}
