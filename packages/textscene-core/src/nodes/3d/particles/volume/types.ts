/**
 * Types of the GPU particles collision and attractor nodes, which Godot draws as a volume: a box
 * of `size`, or a sphere of `radius`, centred on the node.
 */

import type { Vector3 } from '../../../../godot/math/vector';
import type { AttractorFields } from '../../../../shaders/particles/particleCollisions';
import type { Node3DProperties } from '../../../base/node3d/types';

export interface BoxVolumeProperties extends Node3DProperties {
  /** The full size of the box in local units. No setter clamps it. */
  size: Vector3;
}

export interface SphereVolumeProperties extends Node3DProperties {
  /** The radius of the sphere in local units. No setter clamps it. */
  radius: number;
}

export interface SdfVolumeProperties extends BoxVolumeProperties {
  /** A `GPUParticlesCollisionSDF3D::Resolution`: which of 16 to 512 cells divide the longest side. */
  resolution: number;
}

/** What every collision and attractor node gives the server (`gpu_particles_collision_3d.h:39,273`). */
export interface CollisionCull {
  /** The render layers of the emitters it acts on, as a `uint32_t`. */
  cullMask: number;
}

export interface AttractorForce extends CollisionCull, AttractorFields {}

/** The Texture3D a vector field or an SDF samples. */
export interface FieldTexture {
  texture: string | undefined;
}

export interface HeightFieldProperties extends BoxVolumeProperties, CollisionCull {
  /** A `GPUParticlesCollisionHeightField3D::Resolution`: 256 to 8192 texels along the longest side. */
  resolution: number;
  /** The render layers of the geometry the height field is drawn from. */
  heightfieldMask: number;
}

export type SphereAttractorProperties = SphereVolumeProperties & AttractorForce;
export type BoxAttractorProperties = BoxVolumeProperties & AttractorForce;
export type VectorFieldAttractorProperties = BoxVolumeProperties & AttractorForce & FieldTexture;
export type SphereCollisionProperties = SphereVolumeProperties & CollisionCull;
export type BoxCollisionProperties = BoxVolumeProperties & CollisionCull;
export type SdfCollisionProperties = SdfVolumeProperties & CollisionCull & FieldTexture;
