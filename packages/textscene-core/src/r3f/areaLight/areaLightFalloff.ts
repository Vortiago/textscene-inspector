/**
 * Each area light's Godot terms that three's `RectAreaLight` struct lacks, in uniform arrays that
 * every lit program reads by the light's index: the view-space direction the light shines in, its
 * range, attenuation and specular amount, and where its `area_texture` lies in the atlas. The
 * scene's light pass (`SceneShadowFitter.tsx`) writes them before each render, in the order three
 * gives its rect area lights their slots, after it brings the atlas up to date.
 */

import * as THREE from 'three';
import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';

/** An AreaLight3D's `area_range`, `area_attenuation` and `light_specular`. */
interface AreaLightFalloff {
  range: number;
  attenuation: number;
  specular: number;
}

const falloffDeclaration = userDataDeclaration<AreaLightFalloff>(
  'godotAreaLightFalloff',
  ({ range, attenuation, specular }) =>
    typeof range === 'number' && typeof attenuation === 'number' && typeof specular === 'number'
);

/** The `userData` through which a `RectAreaLight` carries its falloff to the writer. */
export function areaLightUserData(falloff: AreaLightFalloff): Record<string, unknown> {
  return falloffDeclaration.userData(falloff);
}

/**
 * The falloff `areaLightUserData` declared, or null for a light that declared none.
 * @perFrame
 */
export function readAreaLightFalloff(light: THREE.RectAreaLight): AreaLightFalloff | null {
  return falloffDeclaration.read(light);
}

/** An area light's local axes: it faces -Z, and its width runs along +X and its height along +Y. */
export const AREA_LIGHT_AXES = {
  facing: new THREE.Vector3(0, 0, -1),
  width: new THREE.Vector3(1, 0, 0),
  height: new THREE.Vector3(0, 1, 0),
} as const;

/** Writes `light`'s `local` axis into `target` as a unit direction in `camera`'s view space. */
export function areaLightViewAxis(
  target: THREE.Vector3,
  local: THREE.Vector3,
  light: THREE.RectAreaLight,
  camera: THREE.Camera
): THREE.Vector3 {
  return target
    .copy(local)
    .transformDirection(light.matrixWorld)
    .transformDirection(camera.matrixWorldInverse);
}
