import type { SpringBoneCollision3DProperties } from '../springbonecollision3d/types';

export interface SpringBoneCollisionCapsule3DProperties extends SpringBoneCollision3DProperties {
  radius: number;
  height: number;
  /** Whether the capsule keeps the bones in, rather than out. */
  inside: boolean;
}
