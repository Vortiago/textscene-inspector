import { QUAD, SIZE } from './meshShapes.mjs';
import { CASTER, CUBE, FLOOR, FLOOR_VIEW, omni, SPOT, sun } from './shadowScenes.mjs';

const FLOOR_MATERIAL = {
  class: 'StandardMaterial3D',
  properties: { albedo_color: 'Color(0.8, 0.75, 0.7, 1)', roughness: '0.8' },
};

const CASTER_MATERIAL = {
  class: 'StandardMaterial3D',
  properties: { albedo_color: 'Color(0.8, 0.3, 0.2, 1)', metallic: '0.3', roughness: '0.4' },
};

const GLOWING_CASTER_MATERIAL = {
  class: 'ORMMaterial3D',
  properties: {
    albedo_color: 'Color(0.2, 0.4, 0.9, 1)',
    emission_enabled: 'true',
    emission: 'Color(0.9, 0.5, 0.1, 1)',
    emission_energy_multiplier: '2.0',
  },
};

/** `Environment.ToneMapper`. */
const TONE_MAPPER = { LINEAR: 0, REINHARDT: 1, FILMIC: 2, ACES: 3, AGX: 4 };

/**
 * What the first release draws in a plain three.js app: BaseMaterial3D surfaces under a sun, an
 * omni and a spot light with shadows, a sky, fog and the Environment's tone map in `tonemap`.
 */
const releaseScene = (name, { tonemap, caster = CASTER_MATERIAL }) => ({
  name,
  ...SIZE,
  camera: FLOOR_VIEW,
  mesh: QUAD,
  object: FLOOR,
  material: FLOOR_MATERIAL,
  others: [{ object: CASTER, material: caster }],
  lights: [sun({ light_energy: 0.6 }), omni(CUBE), SPOT],
  sky: { material: { class: 'ProceduralSkyMaterial', properties: {} } },
  fog: { fog_density: 0.05 },
  tonemap,
});

export const RELEASE_SCENES = [
  releaseScene('release-linear', { tonemap: { tonemap_mode: TONE_MAPPER.LINEAR } }),
  releaseScene('release-linear-exposure', {
    tonemap: { tonemap_mode: TONE_MAPPER.LINEAR, tonemap_exposure: 0.4 },
  }),
  releaseScene('release-reinhard', {
    tonemap: { tonemap_mode: TONE_MAPPER.REINHARDT, tonemap_exposure: 1.5 },
  }),
  releaseScene('release-filmic', { tonemap: { tonemap_mode: TONE_MAPPER.FILMIC, tonemap_white: 6 } }),
  releaseScene('release-aces', {
    tonemap: { tonemap_mode: TONE_MAPPER.ACES, tonemap_exposure: 0.8, tonemap_white: 4 },
  }),
  releaseScene('release-agx', { tonemap: { tonemap_mode: TONE_MAPPER.AGX } }),
  releaseScene('release-agx-contrast', {
    tonemap: { tonemap_mode: TONE_MAPPER.AGX, tonemap_agx_contrast: 2, tonemap_agx_white: 4 },
  }),
  releaseScene('release-emission', {
    tonemap: { tonemap_mode: TONE_MAPPER.FILMIC },
    caster: GLOWING_CASTER_MATERIAL,
  }),
];
