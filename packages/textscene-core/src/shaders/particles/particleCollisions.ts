/** The attractors and colliders a particle system hands its shader each frame, and the test that pairs a collision with a system. */

import { hasSurface, transformAabb, type Aabb } from '../../godot/math/aabb.js';
import { basisGetScale, basisOrthonormalized } from '../../godot/math/basis.js';
import { storedReal as f } from '../../godot/math/real.js';
import {
  affineInverseTransform3D,
  basisOfTransform3D,
  multiplyTransform3D,
  type Transform3D,
} from '../../godot/math/transform3d.js';
import type { Vector3 } from '../../godot/math/vector.js';
import type { MemberValues } from './structWords.js';

export const MAX_ATTRACTORS = 32;
export const MAX_COLLIDERS = 32;
export const MAX_3D_TEXTURES = 7;

const ATTRACTOR_TYPE_SPHERE = 0;
const ATTRACTOR_TYPE_BOX = 1;
const ATTRACTOR_TYPE_VECTOR_FIELD = 2;
const COLLISION_TYPE_SPHERE = 0;
const COLLISION_TYPE_BOX = 1;
const COLLISION_TYPE_SDF = 2;
const COLLISION_TYPE_HEIGHT_FIELD = 3;

/** The emitter's part of `particles_storage.cpp:858-861`. */
export interface ParticleEmitter {
  readonly localCoords: boolean;
  readonly emissionTransform: Transform3D;
  readonly collisionBaseSize: number;
}

interface AttractorFields {
  readonly strength: number;
  readonly attenuation: number;
  readonly directionality: number;
}

interface Placed {
  readonly transform: Transform3D;
}

/** A collision instance in the order Godot's `p_particles->collisions` lists it. `texture` is the host's handle on the field. */
export type CollisionInstance<T> = Placed &
  (
    | ({ readonly type: 'sphere-attract'; readonly radius: number } & AttractorFields)
    | ({ readonly type: 'box-attract'; readonly extents: Vector3 } & AttractorFields)
    | ({
        readonly type: 'vector-field-attract';
        readonly extents: Vector3;
        readonly texture: T;
      } & AttractorFields)
    | { readonly type: 'sphere-collide'; readonly radius: number }
    | { readonly type: 'box-collide'; readonly extents: Vector3 }
    | { readonly type: 'sdf-collide'; readonly extents: Vector3; readonly texture: T }
    | { readonly type: 'heightfield-collide'; readonly extents: Vector3; readonly texture: T }
  );

type AttractorInstance<T> = Extract<CollisionInstance<T>, AttractorFields>;

/** The members of `FrameParams` that collisions fill, and the textures its `texture_index` members name. */
export interface ParticleCollisions<T> {
  readonly particle_size: number;
  readonly attractor_count: number;
  readonly collider_count: number;
  readonly attractors: readonly MemberValues[];
  readonly colliders: readonly MemberValues[];
  readonly textures3D: readonly T[];
  readonly heightfield: T | null;
}

/** `particles_storage.cpp:870-1060` without the 2D SDF block: the instances an emitter reads, in order. */
export function particleCollisionsOf<T>(
  emitter: ParticleEmitter,
  instances: readonly CollisionInstance<T>[]
): ParticleCollisions<T> {
  const toParticles = emitter.localCoords ? affineInverseTransform3D(emitter.emissionTransform) : null;
  const attractors: MemberValues[] = [];
  const colliders: MemberValues[] = [];
  const textures3D: T[] = [];
  let heightfield: T | null = null;
  for (const instance of instances) {
    const toCollider = toParticles
      ? multiplyTransform3D(toParticles, instance.transform)
      : instance.transform;
    const scale = basisGetScale(basisOfTransform3D(toCollider));
    const transform = storedTransform(toCollider);
    if (isAttractor(instance)) {
      if (attractors.length >= MAX_ATTRACTORS) continue;
      const attractor = { transform, ...attractorFields(instance) };
      if (instance.type === 'vector-field-attract') {
        if (textures3D.length >= MAX_3D_TEXTURES) continue;
        attractors.push({
          ...attractor,
          type: ATTRACTOR_TYPE_VECTOR_FIELD,
          extents: scaledExtents(instance.extents, scale),
          texture_index: textures3D.length,
        });
        textures3D.push(instance.texture);
      } else if (instance.type === 'sphere-attract') {
        attractors.push({
          ...attractor,
          type: ATTRACTOR_TYPE_SPHERE,
          extents: sphereExtents(instance.radius, scale),
        });
      } else {
        attractors.push({
          ...attractor,
          type: ATTRACTOR_TYPE_BOX,
          extents: scaledExtents(instance.extents, scale),
        });
      }
      continue;
    }
    if (colliders.length >= MAX_COLLIDERS) continue;
    switch (instance.type) {
      case 'sphere-collide':
        colliders.push({
          transform,
          type: COLLISION_TYPE_SPHERE,
          extents: sphereExtents(instance.radius, scale),
        });
        break;
      case 'box-collide':
        colliders.push({
          transform,
          type: COLLISION_TYPE_BOX,
          extents: scaledExtents(instance.extents, scale),
        });
        break;
      case 'sdf-collide':
        if (textures3D.length >= MAX_3D_TEXTURES) break;
        colliders.push({
          transform,
          type: COLLISION_TYPE_SDF,
          extents: scaledExtents(instance.extents, scale),
          texture_index: textures3D.length,
          // Non-uniform scale is not supported: the shader gets the mean.
          scale: f(f(f(scale[0] + scale[1]) + scale[2]) * 0.333333333333),
        });
        textures3D.push(instance.texture);
        break;
      case 'heightfield-collide':
        if (heightfield !== null) break;
        colliders.push({
          transform,
          type: COLLISION_TYPE_HEIGHT_FIELD,
          extents: scaledExtents(instance.extents, scale),
        });
        heightfield = instance.texture;
        break;
    }
  }
  return {
    particle_size: f(emitter.collisionBaseSize),
    attractor_count: attractors.length,
    collider_count: colliders.length,
    attractors,
    colliders,
    textures3D,
    heightfield,
  };
}

function isAttractor<T>(instance: CollisionInstance<T>): instance is AttractorInstance<T> {
  return (
    instance.type === 'sphere-attract' ||
    instance.type === 'box-attract' ||
    instance.type === 'vector-field-attract'
  );
}

function attractorFields({ strength, attenuation, directionality }: AttractorFields): AttractorFields {
  return { strength: f(strength), attenuation: f(attenuation), directionality: f(directionality) };
}

/** `radius *= (scale.x + scale.y + scale.z) / 3.0`: the sum is a float, the division a double. */
function sphereExtents(radius: number, scale: readonly number[]): number[] {
  const scaledRadius = f(f(radius) * (f(f(scale[0]! + scale[1]!) + scale[2]!) / 3.0));
  return [scaledRadius, scaledRadius, scaledRadius];
}

/** `pc->extents * scale`: `Vector3` times `Vector3`, per axis. */
function scaledExtents({ x, y, z }: Vector3, scale: readonly number[]): number[] {
  return [f(f(x) * scale[0]!), f(f(y) * scale[1]!), f(f(z) * scale[2]!)];
}

/** `MaterialStorage::store_transform` (`material_storage.h:278-295`) of the transform without its scale. */
function storedTransform(toCollider: Transform3D): number[] {
  const n = basisOrthonormalized(basisOfTransform3D(toCollider));
  const { x, y, z } = toCollider.origin;
  return [n[0], n[3], n[6], 0, n[1], n[4], n[7], 0, n[2], n[5], n[8], 0, x, y, z, 1].map(f);
}

/** `particles_collision_get_aabb` (`particles_storage.cpp:1952-1971`): the collision's box in its own space. */
export function collisionAabb(instance: CollisionInstance<unknown>): Aabb {
  if ('radius' in instance) {
    const { radius } = instance;
    return {
      position: { x: -radius, y: -radius, z: -radius },
      size: { x: f(2 * radius), y: f(2 * radius), z: f(2 * radius) },
    };
  }
  const { x, y, z } = instance.extents;
  return {
    position: { x: -x, y: -y, z: -z },
    size: { x: f(x * 2), y: f(y * 2), z: f(z * 2) },
  };
}

/** `instance_xform->xform(p_instance->aabb)` (`renderer_scene_cull.cpp:1695`). */
export function worldAabbOf(transform: Transform3D, aabb: Aabb): Aabb {
  const { basis_x: x, basis_y: y, basis_z: z, origin } = transform;
  return transformAabb([x.x, x.y, x.z, origin.x, y.x, y.y, y.z, origin.y, z.x, z.y, z.z, origin.z], aabb);
}

/**
 * `renderer_scene_cull.cpp:283-288`: the BVH pairs the instances whose boxes overlap, touching included
 * (`bvh_abb.h:217-225`), and the collision's cull mask must share a bit with the system's layers.
 * An instance with no surface never enters the BVH (`renderer_scene_cull.cpp:1679`).
 */
export function pairsWith(
  emitterWorldAabb: Aabb,
  emitterLayers: number,
  instanceWorldAabb: Aabb,
  cullMask: number
): boolean {
  if ((cullMask & emitterLayers) === 0) return false;
  if (!hasSurface(emitterWorldAabb.size) || !hasSurface(instanceWorldAabb.size)) return false;
  return (['x', 'y', 'z'] as const).every(
    (axis) =>
      emitterWorldAabb.position[axis] <= instanceWorldAabb.position[axis] + instanceWorldAabb.size[axis] &&
      instanceWorldAabb.position[axis] <= emitterWorldAabb.position[axis] + emitterWorldAabb.size[axis]
  );
}
