import { SMOOTH_SPHERE, STILL } from './meshShapes.mjs';
import { RELEASE_SCENES } from './releaseScenes.mjs';
import { SKY_SCENES } from './skyScenes.mjs';
import { VOLUMETRIC_FOG_SCENES } from './volumetricFogScenes.mjs';

/** The package README shows these, at a size a reader sees from the npm page. */
const README_SIZE = { width: 480, height: 270, chapter: 'README.md' };

const enlarged = (scenes, name) => {
  const scene = scenes.find((candidate) => candidate.name === name);
  if (!scene) throw new Error(`expected a scene named ${name}, found none`);
  return { ...scene, ...README_SIZE, name: `readme-${name}` };
};

const PROCEDURAL_SKY = { material: { class: 'ProceduralSkyMaterial', properties: {} } };

const SPHERE_CLOSE_UP = { fov: 40, rotation: [-12, 20, 0], position: [1.1, 0.75, 2.9] };

const KEY_SUN = { type: 'DirectionalLight3D', rotation: [-40, -35, 0], properties: { light_energy: 1.2 } };

const sphereScene = (name, source) => ({
  name,
  ...README_SIZE,
  sky: PROCEDURAL_SKY,
  source,
  camera: SPHERE_CLOSE_UP,
  mesh: SMOOTH_SPHERE,
  object: STILL,
  lights: [KEY_SUN],
  rows: [],
});

const USER_SHADER = `shader_type spatial;

void fragment() {
	float bands = smoothstep(0.45, 0.55, fract(UV.y * 9.0 + sin(UV.x * 6.2832 * 3.0) * 0.15));
	ALBEDO = mix(vec3(0.05, 0.25, 0.55), vec3(0.95, 0.65, 0.2), bands);
	METALLIC = bands;
	ROUGHNESS = mix(0.6, 0.15, bands);
	float rim = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
	EMISSION = vec3(0.2, 0.6, 1.0) * rim * (1.0 - bands);
}
`;

const CHROME = `shader_type spatial;

void fragment() {
	ALBEDO = vec3(0.95);
	METALLIC = 1.0;
	ROUGHNESS = 0.05;
}
`;

export const README_MESH_SCENES = [
  sphereScene('readme-user-shader', USER_SHADER),
  sphereScene('readme-chrome-sky', CHROME),
  enlarged(VOLUMETRIC_FOG_SCENES, 'fog-volume-shader'),
  enlarged(RELEASE_SCENES, 'release-emission'),
];

export const README_SKY_SCENES = [enlarged(SKY_SCENES, 'sky-physical-values')];
