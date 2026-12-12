/**
 * Godot's lightmap read in three's lit programs: a lightmapped surface's ambient is its texel of the
 * atlas, at its UV2 placed by its user rect and slice (`scene_forward_clustered.glsl:1835-1876`).
 * Scene and sky ambient give way to it (`:1739-1759`), and so does a ReflectionProbe's
 * (`probeShaderChunk.ts`). three's irradiance is Godot's ambient times PI. The bake's shadowmask
 * replaces or darkens a sun's real-time shadow at the same UV2 (`:2252-2273`, `:2483-2492`).
 */

import type { Material } from 'three';
import type { LightmapAssignment } from './sceneLightmaps';

/**
 * Each material's assignment. Written only by `bindLightmap`, and collected with its material. Not
 * `userData`, which a material's clone copies through JSON.
 */
// eslint-disable-next-line no-restricted-syntax -- bindLightmap writes or deletes an entry from outside
const assignments = new WeakMap<Material, LightmapAssignment>();

/** Gives `material` the lightmap it reads, or none. A rebind needs no recompile. */
export function bindLightmap(material: Material, assignment: LightmapAssignment | null): void {
  if (assignment) assignments.set(material, assignment);
  else assignments.delete(material);
}

/**
 * The lightmap `material` reads, which `bindLightmap` set.
 * @perFrame
 */
export function boundLightmap(material: Material): LightmapAssignment | undefined {
  return assignments.get(material);
}
