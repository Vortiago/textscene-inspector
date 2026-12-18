import type * as THREE from 'three';

/** One LOD of one surface (`mesh_storage.h:479`). */
export interface SurfaceLod {
  /** Godot's `edge_length`: the LOD's error, in the mesh's own units. */
  readonly edgeLength: number;
  /** Its first index in the geometry's index buffer. */
  readonly start: number;
  readonly count: number;
}

const SURFACE_LODS = 'godotSurfaceLods';

/** The LODs of each surface of `geometry`, in draw group order, finest first, or undefined for none. */
export function surfaceLods(geometry: THREE.BufferGeometry): readonly (readonly SurfaceLod[])[] | undefined {
  return geometry.userData[SURFACE_LODS] as readonly (readonly SurfaceLod[])[] | undefined;
}

/** Gives `geometry` the LODs of each of its surfaces, whose indices its index buffer already holds. */
export function setSurfaceLods(
  geometry: THREE.BufferGeometry,
  lods: readonly (readonly SurfaceLod[])[]
): void {
  geometry.userData[SURFACE_LODS] = lods;
}
