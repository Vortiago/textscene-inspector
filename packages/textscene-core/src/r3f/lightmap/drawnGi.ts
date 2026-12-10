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

/** The draw whose lightmap or capture is read. */
interface GiDraw {
  readonly scene: THREE.Scene;
  readonly object: THREE.Object3D;
  readonly material: THREE.Material;
}

/** What a translated surface's draw reads of its lightmap or its capture. */
export interface DrawnGi {
  readonly gi: InstanceGi;
  /** The lightmap's textures, none for a captured draw. */
  readonly textures?: LightmapTextures;
}

/** Written by each translated surface while it mounts: the instance whose capture its host's draws read. */
// eslint-disable-next-line no-restricted-syntax -- bindCaptureSubject writes or deletes an entry from outside
const capturedBy = new WeakMap<THREE.Object3D, CaptureSubject>();

export function bindCaptureSubject(host: THREE.Object3D, subject: CaptureSubject | null): void {
  if (subject) capturedBy.set(host, subject);
  else capturedBy.delete(host);
}

// A point draw is a child its host adds (pointSurface.ts), so it reads its host's capture.
const captureSubjectOf = (object: THREE.Object3D): CaptureSubject | undefined =>
  capturedBy.get(object) ?? (object.parent ? capturedBy.get(object.parent) : undefined);

/**
 * None for a transparent material: only the opaque list lights (render_forward_clustered.cpp:983-1019).
 * @perFrame
 */
export function drawnGiOf({ scene, object, material }: GiDraw): DrawnGi | null {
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
  const subject = captureSubjectOf(object);
  const index = subject ? lightmaps.captures.indexOf(subject) : -1;
  return index < 0 ? null : { gi: captureGi(index) };
}
