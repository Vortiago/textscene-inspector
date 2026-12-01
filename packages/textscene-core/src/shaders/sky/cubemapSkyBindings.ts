import * as THREE from 'three';
import type { Vector3 } from '../../godot/math/vector.js';
import { toneMapperParams } from '../../godot/rendering/environment/toneMapping.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import type { CubemapSky } from './cubemapSky.js';
import type { SkyLight } from './skyBindings.js';

/** The tone mapping the cubemap pass applies to each face (rasterizer_scene_gles3.cpp:2392-2404). */
export interface CubemapToneMapping {
  readonly mode: number;
  readonly exposure: number;
  readonly white: number;
  readonly agxContrast: number;
}

/** Godot's default Environment: linear, at exposure 1 (`environment.h:115-119`). */
export const GODOT_DEFAULT_TONE_MAPPING: CubemapToneMapping = {
  mode: 0,
  exposure: 1,
  white: 1,
  agxContrast: 1.25,
};

/** What one face draw of the cubemap pass reads (`rasterizer_scene_gles3.cpp:993-1012`). */
export interface CubemapSkyScene {
  /** The cube face, `GL_TEXTURE_CUBE_MAP_POSITIVE_X` plus this. */
  readonly face: number;
  /** `POSITION`, the camera's origin. */
  readonly position: Readonly<Vector3>;
  readonly time: number;
  /** `p_sky_energy_multiplier`: the background energy times the exposure normalisation. */
  readonly energy: number;
  readonly toneMapping: CubemapToneMapping;
  /** At most the four lights the sky reads (`rasterizer_scene_gles3.cpp:4426`). */
  readonly lights: readonly SkyLight[];
}

/** `view_normals` and `view_up` of each face (`rasterizer_scene_gles3.cpp:965-980`). */
const FACE_VIEWS: readonly (readonly [Vector3Tuple, Vector3Tuple])[] = [
  [
    [1, 0, 0],
    [0, -1, 0],
  ],
  [
    [-1, 0, 0],
    [0, -1, 0],
  ],
  [
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [0, 0, -1],
  ],
  [
    [0, 0, 1],
    [0, -1, 0],
  ],
  [
    [0, 0, -1],
    [0, -1, 0],
  ],
];

type Vector3Tuple = readonly [number, number, number];

/** `Basis::looking_at(normal, up)` of each face (basis.cpp:1033-1053), as the `orientation` mat4. */
export const CUBE_FACE_ORIENTATIONS: readonly THREE.Matrix4[] = FACE_VIEWS.map(([normal, up]) => {
  const z = new THREE.Vector3(...normal).normalize().negate();
  const x = new THREE.Vector3(...up).cross(z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z);
});

/** A 90 degree perspective whose depth correction flips y (rasterizer_scene_gles3.cpp:983-995). */
const FACE_PROJECTION: Readonly<THREE.Vector4> = new THREE.Vector4(
  0,
  1 / Math.tan(Math.PI / 4),
  0,
  -1 / Math.tan(Math.PI / 4)
);

/** `DIRECTIONAL_LIGHT_ENABLED` (`sky.glsl:72`). */
const LIGHT_ENABLED = 1;

/** The four lights of the sky's light buffer (`rasterizer_scene_gles3.cpp:4426`). */
const SKY_LIGHTS = 4;

/** One value per light slot: the light's, then `empty` past the last light. */
function lightSlots<T>(lights: readonly SkyLight[], valueOf: (light: SkyLight) => T, empty: () => T): T[] {
  return Array.from({ length: SKY_LIGHTS }, (_, slot) => {
    const light = lights[slot];
    return light ? valueOf(light) : empty();
  });
}

/** Each uniform of the cubemap pass that `_update_sky_radiance` and `_setup_sky` set. */
const CUBEMAP_SKY_BINDINGS: readonly Binding<CubemapSkyScene>[] = [
  {
    uniform: 'orientation',
    godot: 'rasterizer_scene_gles3.cpp:1007-1008',
    value: (scene) => CUBE_FACE_ORIENTATIONS[scene.face],
  },
  { uniform: 'projection', godot: 'rasterizer_scene_gles3.cpp:995', value: () => FACE_PROJECTION },
  {
    uniform: 'position',
    godot: 'rasterizer_scene_gles3.cpp:993',
    value: ({ position }) => new THREE.Vector3(position.x, position.y, position.z),
  },
  { uniform: 'time', godot: 'rasterizer_scene_gles3.cpp:994', value: (scene) => scene.time },
  {
    uniform: 'sky_energy_multiplier',
    godot: 'rasterizer_scene_gles3.cpp:996',
    value: (scene) => scene.energy,
  },
  { uniform: 'luminance_multiplier', godot: 'rasterizer_scene_gles3.cpp:997', value: () => 1 },
  {
    uniform: 'TonemapData.exposure',
    godot: 'rasterizer_scene_gles3.cpp:2399',
    value: (scene) => scene.toneMapping.exposure,
  },
  {
    uniform: 'TonemapData.tonemapper',
    godot: 'rasterizer_scene_gles3.cpp:2400',
    value: (scene) => scene.toneMapping.mode,
  },
  {
    uniform: 'TonemapData.tonemapper_params',
    godot: 'rasterizer_scene_gles3.cpp:2401-2405',
    value: ({ toneMapping: { mode, white, agxContrast } }) =>
      new THREE.Vector4(...toneMapperParams(mode, white, agxContrast)),
  },
  {
    uniform: 'directional_light_count',
    godot: 'rasterizer_scene_gles3.cpp:756',
    value: (scene) => Math.min(scene.lights.length, SKY_LIGHTS),
  },
  {
    uniform: 'directional_lights.data.direction_energy',
    godot: 'rasterizer_scene_gles3.cpp:727-736',
    value: ({ lights }) =>
      lightSlots(
        lights,
        (light) => new THREE.Vector4(...light.direction.toArray(), light.energy),
        () => new THREE.Vector4()
      ),
  },
  {
    uniform: 'directional_lights.data.color_size',
    godot: 'rasterizer_scene_gles3.cpp:745-753',
    value: ({ lights }) =>
      lightSlots(
        lights,
        (light) => {
          const stored = light.color.clone().convertLinearToSRGB();
          return new THREE.Vector4(stored.r, stored.g, stored.b, light.size);
        },
        () => new THREE.Vector4()
      ),
  },
  {
    uniform: 'directional_lights.data.enabled_bake_mode',
    godot: 'rasterizer_scene_gles3.cpp:750, 769-772',
    value: ({ lights }) =>
      lightSlots(
        lights,
        () => LIGHT_ENABLED,
        () => 0
      ),
  },
];

/** Writes each uniform of one face draw of `sky` from `scene`. */
export function writeCubemapSkyBindings(sky: CubemapSky, scene: CubemapSkyScene): void {
  writeBindings(CUBEMAP_SKY_BINDINGS, sky.uniforms, scene);
}
