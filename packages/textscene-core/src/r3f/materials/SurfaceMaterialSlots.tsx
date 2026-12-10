/**
 * One `SurfaceMaterialSlot` per surface of a mesh, each attached to its own draw group, and the
 * two rules every per-surface slot keeps: the default surface and the attach key.
 */
import type { ScopedReference } from '../../resources/reading';
import { SurfaceMaterialSlot, type ShaderSurface } from './SurfaceMaterialSlot';
import type { ListedSurface } from './godotPoint';
import type { ParticleProgram } from './godotParticles';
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
  /** The mesh draws points or line segments, placed so, and each material also sizes the points. */
  listed?: ListedSurface;
  /** The mesh draws a particle emitter's instances: the patch that colours them and cuts the flipbook frame. */
  particles?: ParticleProgram;
  /** The draw the mesh is, which decides whether a spatial shader draws on it. */
  drawnOn: ShaderSurface;
  /** Godot's index of each draw group's surface. Omitted, each group's own index. */
  surfaceIndices?: readonly number[];
  /** The rows of the MultiMesh the mesh draws the instances of, none for a plain instance. */
  multiMesh?: MultiMeshFormat;
  /** The mesh is a `THREE.SkinnedMesh`, whose skeleton moves its vertices. */
  skinned?: boolean;
}

export function SurfaceMaterialSlots({
  sources,
  listed,
  particles,
  drawnOn,
  surfaceIndices,
  multiMesh,
  skinned,
}: SurfaceMaterialSlotsProps) {
  const slotSources = surfaceSources(sources);
  return (
    <>
      {slotSources.map((source, i) => (
        <MaterialSurface key={i} surface={surfaceIndices?.[i] ?? i}>
          <SurfaceMaterialSlot
            source={source}
            attach={surfaceAttach(i, slotSources.length)}
            listed={listed}
            particles={particles}
            drawnOn={drawnOn}
            multiMesh={multiMesh}
            skinned={skinned}
          />
        </MaterialSurface>
      ))}
    </>
  );
}
