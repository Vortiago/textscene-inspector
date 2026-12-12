import { CANVAS_SCENES } from './canvasScenes.mjs';
import { MESH_SCENES } from './meshScenes.mjs';
import { PARTICLE_SCENES } from './particleScenes.mjs';
import { README_MESH_SCENES, README_SKY_SCENES } from './readmeScenes.mjs';
import { RELEASE_SCENES } from './releaseScenes.mjs';
import { VOLUMETRIC_FOG_SCENES } from './volumetricFogScenes.mjs';
import { SHOWCASES } from './showcases.mjs';
import { SKY_SCENES } from './skyScenes.mjs';

/** Each scene of the end-to-end run, with the page's function that draws it. */
export const DRAWN_SCENES = [
  ...SHOWCASES.map((spec) => ({ spec, draw: 'drawShowcase' })),
  ...SKY_SCENES.map((spec) => ({ spec, draw: 'drawSky' })),
  ...MESH_SCENES.map((spec) => ({ spec, draw: 'drawMesh' })),
  ...RELEASE_SCENES.map((spec) => ({ spec, draw: 'drawMesh' })),
  ...VOLUMETRIC_FOG_SCENES.map((spec) => ({ spec, draw: 'drawMesh' })),
  ...CANVAS_SCENES.map((spec) => ({ spec, draw: 'drawCanvas' })),
  ...PARTICLE_SCENES.map((spec) => ({ spec, draw: 'drawParticles' })),
  ...README_MESH_SCENES.map((spec) => ({ spec, draw: 'drawMesh' })),
  ...README_SKY_SCENES.map((spec) => ({ spec, draw: 'drawSky' })),
];

export const ALL_SCENES = DRAWN_SCENES.map(({ spec }) => spec);
