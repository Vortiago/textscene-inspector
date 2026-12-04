import type * as THREE from 'three';
import {
  captureGi,
  lightmapGi,
  type InstanceGi,
  type LightmapTextures,
} from '../../shaders/spatial/lightmaps';
import type { CaptureSubject } from './lightmapCaptures';
import { boundLightmap } from './lightmapProgram';
import { lightmapsOf } from './sceneLightmaps';

/** What a translated surface's draw reads of its lightmap or its capture. */
export interface DrawnGi {
  readonly gi: InstanceGi;
  /** The lightmap's textures, none for a captured draw. */
  readonly textures?: LightmapTextures;
}

/** Written by each translated surface while it mounts: the instance whose capture its material reads. */
// eslint-disable-next-line no-restricted-syntax -- bindCaptureSubject writes or deletes an entry from outside
const capturedBy = new WeakMap<THREE.Material, CaptureSubject>();

export function bindCaptureSubject(material: THREE.Material, subject: CaptureSubject | null): void {
  if (subject) capturedBy.set(material, subject);
  else capturedBy.delete(material);
}

/**
 * The lightmap or capture a draw of `material` in `scene` reads: none for a transparent one, which
 * only the opaque list lights, nor for a lightmap the cull left out (`render_forward_clustered.cpp:983-1019`).
 */
export function drawnGiOf(scene: THREE.Scene, material: THREE.Material): DrawnGi | null {
  if (material.transparent) return null;
  const lightmaps = lightmapsOf(scene);
  const assignment = boundLightmap(material);
  if (assignment) {
    const { lightmap, user } = assignment;
    const index = lightmaps.shown.indexOf(lightmap);
    if (index < 0 || !lightmap.atlas) return null;
    return {
      gi: lightmapGi({
        index,
        slice: user.sliceIndex,
        uvScale: user.uvScale,
        usesSphericalHarmonics: lightmap.usesSphericalHarmonics,
      }),
      textures: { lightmap: lightmap.atlas, shadowmask: lightmap.shadowmask },
    };
  }
  const subject = capturedBy.get(material);
  const index = subject ? lightmaps.captures.indexOf(subject) : -1;
  return index < 0 ? null : { gi: captureGi(index) };
}
