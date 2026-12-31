import type { SpringBoneCollision3DProperties } from '../springbonecollision3d/types';

export interface SpringBoneCollisionSphere3DProperties extends SpringBoneCollision3DProperties {
  radius: number;
  /** Whether the sphere keeps the bones in, rather than out. */
  inside: boolean;
}
