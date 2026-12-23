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
