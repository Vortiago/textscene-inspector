import type * as THREE from 'three';

// render_forward_clustered.cpp:4183-4241
/** Where a draw stands among the draws of its geometry instance. */
export interface DrawPlace {
  /** 0 for the surface's own draw, then the ordinal of each `next_pass` link, the overlay and its links. */
  readonly pass: number;
  /** Godot's index of the surface of each draw group, by the group's material index. Omitted, that index. */
  readonly surfaceIndices?: readonly number[];
}

/** Written only by `setDrawPlace`. A map: the sort reads it for every draw, and a read builds nothing. */
// eslint-disable-next-line no-restricted-syntax -- `setDrawPlace` writes it, so no read builds a value and perObject does not fit.
const places = new WeakMap<THREE.Object3D, DrawPlace>();

/**
 * Null, an element's `ref` on release, places nothing.
 * @canonical Give a draw its surface and pass among its instance's draws
 */
export function setDrawPlace(object: THREE.Object3D | null, place: DrawPlace): void {
  if (object) places.set(object, place);
}

/**
 * The pass of a draw of `object`. A draw that no instance placed, such as a canvas item, draws at pass 0.
 * @perFrame
 */
export function drawPassOf(object: THREE.Object3D): number {
  return places.get(object)?.pass ?? 0;
}

/**
 * Godot's surface index of a draw of `group`. Every group of a draw no instance placed reads 0.
 * @perFrame
 */
export function drawSurfaceIndexOf(object: THREE.Object3D, group: THREE.GeometryGroup | null): number {
  const place = places.get(object);
  if (!place) return 0;
  const index = group?.materialIndex ?? 0;
  return place.surfaceIndices?.[index] ?? index;
}
