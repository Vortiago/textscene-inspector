/** Godot 4.6.3's MultiMesh facts a scene's properties carry. */

import { enumNamesByValue } from '../classdb/enumNames.js';

/** `MultiMesh::TransformFormat` (`scene/resources/multimesh.h:41-44`). */
export const MultiMeshTransformFormat = {
  TRANSFORM_2D: 0,
  TRANSFORM_3D: 1,
} as const;

/** The rows a MultiMesh buffer holds for each instance, which pick the program it draws with. */
export interface MultiMeshFormat {
  /** `TRANSFORM_2D`: two transform rows, not three. */
  readonly is2D: boolean;
  readonly usesColors: boolean;
  readonly usesCustomData: boolean;
  /** A particle buffer's rows for each particle, its trail's sections; none for a MultiMesh. */
  readonly particleTrailSteps?: number;
}

/** Every particle draw holds a colour and custom data (`render_forward_clustered.cpp:4353-4357`). */
const PARTICLE_ROWS: MultiMeshFormat = {
  is2D: false,
  usesColors: true,
  usesCustomData: true,
  particleTrailSteps: 1,
};

/** Written only by `particleRows`: one format for each step count, which lives as long as the page. */
const trailRows = new Map<number, MultiMeshFormat>([[1, PARTICLE_ROWS]]);

/** The rows of a particle buffer of `trailSteps` sections for each particle. */
export function particleRows(trailSteps: number): MultiMeshFormat {
  let rows = trailRows.get(trailSteps);
  if (!rows) trailRows.set(trailSteps, (rows = { ...PARTICLE_ROWS, particleTrailSteps: trailSteps }));
  return rows;
}

/** A CPUParticles3D's MultiMesh, with colours and custom data (`cpu_particles_3d.cpp:86`). */
export const CPU_PARTICLE_ROWS: MultiMeshFormat = { is2D: false, usesColors: true, usesCustomData: true };

/** A buffer of 3D transforms alone, as a GridMap octant allocates it (`grid_map.cpp:772`). */
export const TRANSFORMS_ALONE: MultiMeshFormat = { is2D: false, usesColors: false, usesCustomData: false };

/** `MultiMesh::PhysicsInterpolationQuality` without `INTERP_QUALITY_` (`multimesh.h:46-49`). */
const PhysicsInterpolationQuality = {
  FAST: 0,
  HIGH: 1,
} as const;

export const MULTI_MESH_TRANSFORM_FORMAT_NAMES = enumNamesByValue(MultiMeshTransformFormat);
export const MULTI_MESH_PHYSICS_INTERPOLATION_QUALITY_NAMES = enumNamesByValue(PhysicsInterpolationQuality);
