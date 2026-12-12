import { centredAabb, hasSurface, transformAabb, type Aabb } from '../../godot/math/aabb.js';
import { storedReal as f } from '../../godot/math/real.js';
import type { Transform3D } from '../../godot/math/transform3d.js';
import type { Vector3 } from '../../godot/math/vector.js';

export const ATTRACTOR_FIELD_NAMES = ['strength', 'attenuation', 'directionality'] as const;

/** The force shape every attractor shares. */
export type AttractorFields = { readonly [Name in (typeof ATTRACTOR_FIELD_NAMES)[number]]: number };

interface Placed {
  readonly transform: Transform3D;
}

/** Listed in the order of Godot's `p_particles->collisions`. */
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

/** The force of `source` alone, whatever else it carries. */
export function attractorFieldsOf(source: AttractorFields): AttractorFields {
  return Object.fromEntries(ATTRACTOR_FIELD_NAMES.map((name) => [name, source[name]])) as AttractorFields;
}

/** `particles_storage.cpp:1952-1971`; the position is float-rounded with the size, as Godot's member is. */
export function collisionAabb(instance: CollisionInstance<unknown>): Aabb {
  if ('radius' in instance) {
    const size = f(2 * instance.radius);
    return centredAabb({ x: size, y: size, z: size });
  }
  const { x, y, z } = instance.extents;
  return centredAabb({ x: f(x * 2), y: f(y * 2), z: f(z * 2) });
}

/** `instance_xform->xform(p_instance->aabb)` (`renderer_scene_cull.cpp:1695`). */
export function worldAabbOf(transform: Transform3D, aabb: Aabb): Aabb {
  const { basis_x: x, basis_y: y, basis_z: z, origin } = transform;
  return transformAabb([x.x, x.y, x.z, origin.x, y.x, y.y, y.z, origin.y, z.x, z.y, z.z, origin.z], aabb);
}

/** Touching boxes pair (`bvh_abb.h:217-225`); no surface, no pair (`renderer_scene_cull.cpp:1679`). */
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
