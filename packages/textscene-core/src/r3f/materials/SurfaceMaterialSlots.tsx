/**
 * One `SurfaceMaterialSlot` per surface of a mesh, each attached to its own draw group, and the
 * two rules every per-surface slot keeps: the default surface and the attach key.
 */
import type { ScopedReference } from '../../resources/reading';
import { SurfaceMaterialSlot } from './SurfaceMaterialSlot';
import { MaterialSurface } from '../instanceUniforms/materialOrder';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';

const DEFAULT_SURFACE: readonly (ScopedReference | undefined)[] = [undefined];

/** The sources to draw: a mesh that declares no surface material still draws Godot's default one. */
export function surfaceSources(
  sources: readonly (ScopedReference | undefined)[]
): readonly (ScopedReference | undefined)[] {
  return sources.length === 0 ? DEFAULT_SURFACE : sources;
}

/**
 * The sources an instance draws: `material_override` stands in front of every surface's own
 * material (`render_forward_clustered.cpp:4206`).
 */
export function overriddenSources(
  sources: readonly (ScopedReference | undefined)[],
  override: ScopedReference | undefined
): readonly (ScopedReference | undefined)[] {
  const own = surfaceSources(sources);
  return override ? own.map(() => override) : own;
}

/**
 * The attach key of draw group `index`. A mesh of one surface keeps the singular key, so
 * `mesh.material` stays one material rather than a length-1 array.
 */
export function surfaceAttach(index: number, surfaceCount: number): string {
  return surfaceCount > 1 ? `material-${index}` : 'material';
}

interface SurfaceMaterialSlotsProps {
  /** `sources[i]` is the material of draw group `i`. */
  sources: readonly (ScopedReference | undefined)[];
  /** Godot's index of each draw group's surface. Omitted, each group's own index. */
  surfaceIndices?: readonly number[];
  /** The rows of the MultiMesh the mesh draws the instances of, none for a plain instance. */
  multiMesh?: MultiMeshFormat;
  /** The mesh is a `THREE.SkinnedMesh`, whose skeleton moves its vertices. */
  skinned?: boolean;
  /** The surface holds blend shapes, which its draw's weights mix in. */
  blendShapes?: boolean;
}

export function SurfaceMaterialSlots({
  sources,
  surfaceIndices,
  multiMesh,
  skinned,
  blendShapes,
}: SurfaceMaterialSlotsProps) {
  const slotSources = surfaceSources(sources);
  return (
    <>
      {slotSources.map((source, i) => (
        <MaterialSurface key={i} surface={surfaceIndices?.[i] ?? i}>
          <SurfaceMaterialSlot
            source={source}
            attach={surfaceAttach(i, slotSources.length)}
            multiMesh={multiMesh}
            skinned={skinned}
            blendShapes={blendShapes}
          />
        </MaterialSurface>
      ))}
    </>
  );
}
