import type * as THREE from 'three';
import type { LightmapDraw, LightmapTextures } from '../../shaders/spatial/lightmaps';
import { boundLightmap } from './lightmapProgram';
import { lightmapsOf } from './sceneLightmaps';

/** Where a translated surface's draw reads its lightmap, and the textures it reads. */
export interface DrawnLightmap {
  readonly draw: LightmapDraw;
  readonly textures: LightmapTextures;
}

/**
 * The lightmap a draw of `material` in `scene` reads: none for a transparent one, which only the
 * opaque list lights, nor for a lightmap the cull left out (`render_forward_clustered.cpp:985-1003`).
 */
export function drawnLightmapOf(scene: THREE.Scene, material: THREE.Material): DrawnLightmap | null {
  const assignment = boundLightmap(material);
  if (!assignment || material.transparent) return null;
  const { lightmap, user } = assignment;
  const index = lightmapsOf(scene).shown.indexOf(lightmap);
  if (index < 0 || !lightmap.atlas) return null;
  return {
    draw: {
      index,
      slice: user.sliceIndex,
      uvScale: user.uvScale,
      usesSphericalHarmonics: lightmap.usesSphericalHarmonics,
    },
    textures: { lightmap: lightmap.atlas, shadowmask: lightmap.shadowmask },
  };
}
