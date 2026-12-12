import { QUAD, SIZE } from './meshShapes.mjs';
import { CASTER, CUBE, FLOOR, FLOOR_VIEW, omni, SPOT, sun } from './shadowScenes.mjs';
import { CASTER_MATERIAL, FLOOR_MATERIAL } from './releaseScenes.mjs';

/** `RenderingServer.FogVolumeShape`. */
const SHAPE = { ELLIPSOID: 0, CONE: 1, CYLINDER: 2, BOX: 3, WORLD: 4 };

/** Without temporal reprojection one frame shows the whole fog, as each frame after the first does. */
const STILL_FOG = { volumetric_fog_temporal_reprojection_enabled: 'false' };

const fogMaterial = (properties = {}) => ({ class: 'FogMaterial', properties });

const volume = (shape, { size = [1.6, 1.2, 1.6], position = [0, 0.6, 0], ...entry } = {}) => ({
  shape,
  size,
  position,
  ...entry,
  ...(entry.source ? {} : { material: entry.material ?? fogMaterial() }),
});

/** A fog shader that writes each of its outputs from its inputs. */
const FOG_SHADER = `shader_type fog;
uniform vec3 tint = vec3(0.9, 0.4, 0.2);
void fog() {
	DENSITY = clamp(1.0 - length(UVW - 0.5) * 2.0, 0.0, 1.0) * 4.0;
	ALBEDO = tint * (0.5 + 0.5 * sin(WORLD_POSITION.x * 4.0));
	EMISSION = vec3(0.05) * clamp(-SDF, 0.0, 1.0);
}
`;

const fogScene = (
  name,
  { volumetric = {}, volumes = [], lights = [sun({ light_energy: 0.6 }), omni(CUBE), SPOT] }
) => ({
  name,
  ...SIZE,
  camera: FLOOR_VIEW,
  mesh: QUAD,
  object: FLOOR,
  material: FLOOR_MATERIAL,
  others: [{ object: CASTER, material: CASTER_MATERIAL }],
  lights,
  volumetric: { ...STILL_FOG, ...volumetric },
  volumes,
});

export const VOLUMETRIC_FOG_SCENES = [
  fogScene('fog-environment', { volumetric: { volumetric_fog_density: '0.05' } }),
  fogScene('fog-environment-dense', {
    volumetric: {
      volumetric_fog_density: '0.2',
      volumetric_fog_albedo: 'Color(0.6, 0.7, 1, 1)',
      volumetric_fog_emission: 'Color(0.05, 0.02, 0, 1)',
      volumetric_fog_emission_energy: '2.0',
    },
  }),
  fogScene('fog-anisotropy-forward', {
    volumetric: { volumetric_fog_density: '0.08', volumetric_fog_anisotropy: '0.7' },
  }),
  fogScene('fog-anisotropy-back', {
    volumetric: { volumetric_fog_density: '0.08', volumetric_fog_anisotropy: '-0.5' },
  }),
  fogScene('fog-length-short', {
    volumetric: {
      volumetric_fog_density: '0.08',
      volumetric_fog_length: '8.0',
      volumetric_fog_detail_spread: '1.0',
    },
  }),
  fogScene('fog-sun-only', {
    volumetric: { volumetric_fog_density: '0.1' },
    lights: [sun({ light_energy: 1.5, light_volumetric_fog_energy: 2 })],
  }),
  fogScene('fog-omni-spot', {
    volumetric: { volumetric_fog_density: '0.1' },
    lights: [omni(CUBE), { ...SPOT, properties: { ...SPOT.properties, light_volumetric_fog_energy: 4 } }],
  }),
  fogScene('fog-volume-box', { volumes: [volume(SHAPE.BOX)] }),
  fogScene('fog-volume-ellipsoid', {
    volumes: [
      volume(SHAPE.ELLIPSOID, { material: fogMaterial({ density: '2.0', albedo: 'Color(1, 0.5, 0.3, 1)' }) }),
    ],
  }),
  fogScene('fog-volume-cone', {
    volumes: [
      volume(SHAPE.CONE, {
        material: fogMaterial({ edge_fade: '0.5', emission: 'Color(0.2, 0.1, 0.4, 1)' }),
      }),
    ],
  }),
  fogScene('fog-volume-cylinder', {
    volumes: [volume(SHAPE.CYLINDER, { material: fogMaterial({ height_falloff: '2.0', density: '0.5' }) })],
  }),
  fogScene('fog-volume-world-negative', {
    volumetric: { volumetric_fog_density: '0.1' },
    volumes: [
      volume(SHAPE.WORLD, { material: fogMaterial({ density: '-0.05' }) }),
      volume(SHAPE.BOX, { position: [0.8, 0.6, 0], material: fogMaterial({ density: '-1.0' }) }),
    ],
  }),
  fogScene('fog-volume-zero-density', {
    volumetric: { volumetric_fog_density: '0.05' },
    volumes: [volume(SHAPE.BOX, { material: fogMaterial({ density: '0.0' }) })],
  }),
  fogScene('fog-volume-shader', { volumes: [volume(SHAPE.BOX, { source: FOG_SHADER })] }),
];
