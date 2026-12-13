import type { Vector3 } from '../../../../godot/math/vector.js';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types.js';

export interface AxisLimits {
  limitAngle: number;
  dampThreshold: number;
  positiveLimitAngle: number;
  positiveDampThreshold: number;
  negativeLimitAngle: number;
  negativeDampThreshold: number;
}

export interface LookAtModifier3DProperties extends SkeletonModifier3DProperties {
  targetNode: string;
  boneName: string;
  bone: number;
  forwardAxis: number;
  primaryRotationAxis: number;
  useSecondaryRotation: boolean;
  relative: boolean;
  originFrom: number;
  originBoneName: string;
  originBone: number;
  originExternalNode: string;
  originOffset: Vector3;
  originSafeMargin: number;
  duration: number;
  transitionStarted: boolean;
  transitionType: number;
  easeType: number;
  useAngleLimitation: boolean;
  symmetryLimitation: boolean;
  primary: AxisLimits;
  secondary: AxisLimits;
}
