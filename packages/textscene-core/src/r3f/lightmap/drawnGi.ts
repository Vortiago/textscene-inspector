import type * as THREE from 'three';
import {
  captureGi,
  lightmapGi,
  type InstanceGi,
  type LightmapTextures,
} from '../../shaders/spatial/lightmaps';
import { replacedMaterialOf } from '../../shaders/pipeline/debugSurfaces';
import { rendersUnlit } from '../debugDraw/renderedDebugDraw';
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

/** A host's capture subject, and how many of the host's mounted materials hold it. */
interface HeldSubject {
  readonly subject: CaptureSubject;
  holders: number;
}

/** Written only by `holdCaptureSubject`. An entry goes when the last material that holds it detaches. */
// eslint-disable-next-line no-restricted-syntax -- holdCaptureSubject writes or deletes an entry from outside
const capturedBy = new WeakMap<THREE.Object3D, HeldSubject>();

/** Binds `subject` to `host`'s draws until every material that holds it lets go: a host mounts several. */
export function holdCaptureSubject(host: THREE.Object3D, subject: CaptureSubject): () => void {
  const held = capturedBy.get(host);
  const entry = held?.subject === subject ? held : { subject, holders: 0 };
  entry.holders++;
  capturedBy.set(host, entry);
  return () => {
    entry.holders--;
    if (entry.holders === 0 && capturedBy.get(host) === entry) capturedBy.delete(host);
  };
}

// A point draw is a child its host adds (pointSurface.ts), so it reads its host's capture.
const captureSubjectOf = (object: THREE.Object3D): CaptureSubject | undefined =>
  (capturedBy.get(object) ?? (object.parent ? capturedBy.get(object.parent) : undefined))?.subject;

/**
 * None for a transparent material: only the opaque list lights (render_forward_clustered.cpp:983-1019).
 * @perFrame
 */
export function drawnGiOf({ scene, object, material }: GiDraw): DrawnGi | null {
  if (material.transparent) return null;
  const lightmaps = lightmapsOf(scene);
  const assignment = boundLightmap(replacedMaterialOf(material));
  if (assignment) {
    const { lightmap, user } = assignment;
    const index = shownIndexOf(lightmaps, assignment);
    if (index < 0) return null;
    return {
      gi: lightmapGi({
        index,
        slice: user.sliceIndex,
        uvScale: user.uvScale,
        usesSphericalHarmonics: lightmap.usesSphericalHarmonics,
      }),
      textures: { lightmap: lightmap.atlas!, shadowmask: lightmap.shadowmask },
    };
  }
  const index = captureIndexOf(lightmaps, object);
  return index < 0 ? null : { gi: captureGi(index) };
}

/**
 * Whether `drawnGiOf` gives the draw any GI, with no allocation, for the list sort.
 * @perFrame
 */
export function drawsGi(scene: THREE.Scene, object: THREE.Object3D, material: THREE.Material): boolean {
  if (material.transparent) return false;
  const lightmaps = lightmapsOf(scene);
  const assignment = boundLightmap(replacedMaterialOf(material));
  return (assignment ? shownIndexOf(lightmaps, assignment) : captureIndexOf(lightmaps, object)) >= 0;
}

/**
 * The index of the bound lightmap among those shown, or -1 for one hidden, with no atlas yet, or unlit.
 * @perFrame
 */
function shownIndexOf(
  lightmaps: ReturnType<typeof lightmapsOf>,
  { lightmap }: NonNullable<ReturnType<typeof boundLightmap>>
): number {
  if (!lightmap.atlas || rendersUnlit()) return -1;
  return lightmaps.shown.indexOf(lightmap);
}

/**
 * `render_forward_clustered.cpp:1005`
 * @perFrame
 */
function captureIndexOf(lightmaps: ReturnType<typeof lightmapsOf>, object: THREE.Object3D): number {
  const subject = captureSubjectOf(object);
  return subject ? lightmaps.captures.indexOf(subject) : -1;
}
