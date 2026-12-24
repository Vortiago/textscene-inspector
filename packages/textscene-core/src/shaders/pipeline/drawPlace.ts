import type * as THREE from 'three';

// render_forward_clustered.cpp:4183-4241
/** Where a draw stands among the draws of its geometry instance. */
export interface DrawPlace {
  /** 0 for the surface's own draw, then the ordinal of each `next_pass` link, the overlay and its links. */
  readonly pass: number;
  /** Godot's index of the surface of each draw group, by the group's material index. Omitted, that index. */
  readonly surfaceIndices?: readonly number[];
}

/** A draw no instance placed, such as a canvas item. Each group reads surface 0, so three's order stands. */
const UNPLACED: DrawPlace = Object.freeze({ pass: 0 });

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

/** A draw of one draw group of its host, as the points of a surface draw through a child of the surface. */
interface StandIn {
  readonly host: THREE.Object3D;
  readonly drawGroup: number;
}

/** Written only by `setStandIn`, a map for the reason `places` is one. */
// eslint-disable-next-line no-restricted-syntax -- `setStandIn` writes it, so no read builds a value and perObject does not fit.
const standIns = new WeakMap<THREE.Object3D, StandIn>();

/** `drawn` draws at the place of `drawGroup` of `host`, which may get its own place later. */
export function setStandIn(drawn: THREE.Object3D, host: THREE.Object3D, drawGroup: number | null): void {
  standIns.set(drawn, { host, drawGroup: drawGroup ?? 0 });
}

/**
 * The host `object` stands in for a draw group of, or null for a draw that is no stand-in.
 * @perFrame
 */
function standInHostOf(object: THREE.Object3D): THREE.Object3D | null {
  return standIns.get(object)?.host ?? null;
}

/**
 * Whether `object` draws the geometry of its surface again, as a surface's points and its passes do.
 * @canonical Tell a draw that repeats its surface from the surface's own
 * @perFrame
 */
export function redrawsSurface(object: THREE.Object3D): boolean {
  return standIns.has(object) || drawPlaceOf(object).pass > 0;
}

/**
 * The place of a draw of `object`, or the place of a draw no instance placed.
 * @perFrame
 */
export function drawPlaceOf(object: THREE.Object3D): DrawPlace {
  return places.get(standInHostOf(object) ?? object) ?? UNPLACED;
}

/**
 * Godot's surface index of a draw of `group` of `object`.
 * @perFrame
 */
export function godotSurfaceIndexOf(object: THREE.Object3D, group: THREE.GeometryGroup | null): number {
  const place = drawPlaceOf(object);
  if (place === UNPLACED) return 0;
  const index = standIns.get(object)?.drawGroup ?? group?.materialIndex ?? 0;
  return place.surfaceIndices?.[index] ?? index;
}
