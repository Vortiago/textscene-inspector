import { vector3DotComponents, vector3Length, type Vector3 } from '../math/vector.js';

// visual_instance_3d.cpp:536-538
/** `sorting_offset` and `sorting_use_aabb_center`, which only a GeometryInstance3D stores. */
export interface InstanceSorting {
  readonly offset: number;
  readonly usesAabbCenter: boolean;
}

/** A box in world space, by its least and greatest corners. */
interface WorldBox {
  readonly min: Readonly<Vector3>;
  readonly max: Readonly<Vector3>;
}

/** What the depth of an instance reads of it. */
export interface SortedInstance {
  /** `transformed_aabb`: the instance's box in world space. */
  readonly box: WorldBox;
  /** `transform.origin`: the node's place in world space. */
  readonly origin: Readonly<Vector3>;
  readonly sorting: InstanceSorting;
}

/** What the depth of an instance reads of the camera. */
export interface SortView {
  readonly isOrthogonal: boolean;
  readonly position: Readonly<Vector3>;
  /** The way the camera looks, of length 1. */
  readonly forward: Readonly<Vector3>;
  /** `z_near` of the projection. */
  readonly near: number;
}

/**
 * `inst->depth` (`render_forward_clustered.cpp:941-956`).
 * @perFrame
 */
export function instanceSortDepth(instance: SortedInstance, view: SortView): number {
  const distance = view.isOrthogonal ? nearPlaneDistance(instance, view) : cameraDistance(instance, view);
  return distance - instance.sorting.offset;
}

/** @perFrame */
function cameraDistance({ box, origin, sorting }: SortedInstance, view: SortView): number {
  if (!sorting.usesAabbCenter) return distanceFromCamera(origin.x, origin.y, origin.z, view);
  const { min, max } = box;
  return distanceFromCamera((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2, view);
}

/** @perFrame */
function distanceFromCamera(x: number, y: number, z: number, { position }: SortView): number {
  return vector3Length(x - position.x, y - position.y, z - position.z);
}

// `AABB::get_support` (`aabb.h:230-243`).
/** @perFrame */
function nearPlaneDistance({ box, origin, sorting }: SortedInstance, view: SortView): number {
  if (!sorting.usesAabbCenter) return distanceAheadOfNearPlane(origin.x, origin.y, origin.z, view);
  const { forward } = view;
  const { min, max } = box;
  return distanceAheadOfNearPlane(
    forward.x < 0 ? max.x : min.x,
    forward.y < 0 ? max.y : min.y,
    forward.z < 0 ? max.z : min.z,
    view
  );
}

// `Plane::distance_to` (`plane.h:105-107`).
/** @perFrame */
function distanceAheadOfNearPlane(
  x: number,
  y: number,
  z: number,
  { forward, position, near }: SortView
): number {
  return (
    vector3DotComponents(forward.x, forward.y, forward.z, x - position.x, y - position.y, z - position.z) -
    near
  );
}
