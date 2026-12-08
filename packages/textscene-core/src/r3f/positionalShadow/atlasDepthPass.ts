/**
 * Draws spot lights, split suns and area lights into their atlases, through three's own shadow pass
 * with those lights alone. three's pass takes care of the casters' cull, their draw hooks and the slot's
 * viewport and clear. Its depth material is private, so each caster wears the atlas's depth material
 * as its own `customDepthMaterial` for the draw (r187 `WebGLShadowMap.js:435-439`), which also writes the
 * depth into the atlas's colour for the blocker search.
 */

import type * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import type { AreaShadowLight } from './atlasAreaShadow.js';
import type { AtlasSpotShadow } from './atlasSpotShadow.js';
import { isSplitSun, type SplitSunLight } from '../directionalShadow/splitSun.js';
import { storedDepthRead } from '../directionalShadow/storedDepthRead.js';
import {
  AtlasDepthMaterial,
  FlattenedAtlasDepthMaterial,
  FlattenedFloatAtlasDepthMaterial,
  FloatAtlasDepthMaterial,
  ParaboloidDepthMaterial,
  SunAtlasDepthMaterial,
  sunCasterBias,
} from './atlasDepthMaterials.js';

/** three's shadow pass as three wrote it, and the shadow map it draws for. */
export interface ThreeShadowPass {
  shadowMap: THREE.WebGLShadowMap;
  draw: THREE.WebGLShadowMap['render'];
}

type SpotShadowLight = THREE.SpotLight & { shadow: AtlasSpotShadow };

/** A light whose casters three projects as it projects them for its own pass. */
export type ProjectedShadowLight = SpotShadowLight | SplitSunLight;

/** The depth material of every spot light. */
const atlasDepth = new AtlasDepthMaterial();

/** The depth material of an unflattened split sun on a page with a byte colour. */
const sunDepth = new SunAtlasDepthMaterial();

/** The one depth material the casters of a split sun with a pancake size draw with. */
const flattenedDepth = new FlattenedAtlasDepthMaterial();

/** The depth materials of a split sun on a page whose directional atlas holds a float colour. */
const floatDepth = new FloatAtlasDepthMaterial();
const flattenedFloatDepth = new FlattenedFloatAtlasDepthMaterial();

/** The one depth material every area light's casters draw with: each vertex bent onto its paraboloid. */
const areaDepth = new ParaboloidDepthMaterial();

/**
 * Draws `lights`, each of which holds its place in an atlas. The caller decides that the pass draws
 * this frame: three's pass clears the map's `needsUpdate`, so this sets it again.
 * @perFrame
 */
export function drawProjectedShadows(
  pass: ThreeShadowPass,
  lights: readonly ProjectedShadowLight[],
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  const isFloatRead = storedDepthRead() === 'float';
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    lightsWearing[PROJECTED_DEPTHS.indexOf(depthOf(light, isFloatRead))]!.push(light);
  }
  try {
    // Indexed, not a Map's entries: each entry is an array built each frame.
    for (let index = 0; index < PROJECTED_DEPTHS.length; index++)
      drawWearing(pass, lightsWearing[index]!, PROJECTED_DEPTHS[index]!, scene, camera);
  } finally {
    lightsWearing.forEach(empty);
  }
}

const PROJECTED_DEPTHS: readonly THREE.MeshDepthMaterial[] = [
  flattenedFloatDepth,
  floatDepth,
  flattenedDepth,
  sunDepth,
  atlasDepth,
];

/** Written only by `drawProjectedShadows`, which empties each group once drawn: no array per frame. */
const lightsWearing: ProjectedShadowLight[][] = PROJECTED_DEPTHS.map(() => []);

const empty = (group: ProjectedShadowLight[]) => truncate(group, 0);

function depthOf(light: ProjectedShadowLight, isFloatRead: boolean): THREE.MeshDepthMaterial {
  if (!isSplitSun(light)) return atlasDepth;
  if (light.shadow.flattensNearCasters) return isFloatRead ? flattenedFloatDepth : flattenedDepth;
  return isFloatRead ? floatDepth : sunDepth;
}

/**
 * Draws `lights` as `drawProjectedShadows` does, each caster bent onto the light's paraboloid.
 * @perFrame
 */
export function drawAreaShadows(
  pass: ThreeShadowPass,
  lights: readonly AreaShadowLight[],
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  drawWearing(pass, lights, areaDepth, scene, camera);
}

type AtlasLight = ProjectedShadowLight | AreaShadowLight;

/** @perFrame */
function drawWearing(
  pass: ThreeShadowPass,
  lights: readonly AtlasLight[],
  depth: THREE.MeshDepthMaterial,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (lights.length === 0) return;
  wear(scene, depth);
  try {
    drawBiasedApart(pass, lights, scene, camera);
  } finally {
    restoreDepth();
  }
}

/** Written only by `drawBiasedApart`, which empties both after each draw: no array per frame. */
const unbiasedLights: AtlasLight[] = [];
const biasedLight: AtlasLight[] = [];

/**
 * One uniform holds the caster bias, so each sun with one draws alone, after the rest draw together.
 * @perFrame
 */
function drawBiasedApart(
  pass: ThreeShadowPass,
  lights: readonly AtlasLight[],
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  try {
    for (let index = 0; index < lights.length; index++) {
      if (casterBiasOf(lights[index]!) === 0) unbiasedLights.push(lights[index]!);
    }
    drawLights(pass, unbiasedLights, scene, camera);
    for (let index = 0; index < lights.length; index++) {
      const casterBias = casterBiasOf(lights[index]!);
      if (casterBias === 0) continue;
      sunCasterBias.value = casterBias;
      biasedLight[0] = lights[index]!;
      drawLights(pass, biasedLight, scene, camera);
    }
  } finally {
    sunCasterBias.value = 0;
    truncate(unbiasedLights, 0);
    truncate(biasedLight, 0);
  }
}

function casterBiasOf(light: AtlasLight): number {
  return isSplitSun(light) ? light.shadow.casterBias : 0;
}

/** @perFrame */
function drawLights(
  { shadowMap, draw }: ThreeShadowPass,
  lights: AtlasLight[],
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (lights.length === 0) return;
  for (let index = 0; index < lights.length; index++) lights[index]!.shadow.needsUpdate = true;
  shadowMap.needsUpdate = true;
  draw(lights, scene, camera);
}

/** Written only by `wear`, and emptied by `restoreDepth`: each caster that wears the depth, and what it wore. */
const wornCasters: THREE.Object3D[] = [];
const wornMaterials: (THREE.Material | undefined)[] = [];
/** Written only by `wear`: the depth material `wearCaster` puts on a caster. */
let wornDepth: THREE.Material;

/** @perFrame */
function wear(scene: THREE.Object3D, depth: THREE.Material): void {
  wornDepth = depth;
  scene.traverse(wearCaster);
}

/** @perFrame */
function wearCaster(object: THREE.Object3D): void {
  if (!object.castShadow) return;
  wornCasters.push(object);
  wornMaterials.push(object.customDepthMaterial);
  object.customDepthMaterial = wornDepth;
}

/** @perFrame */
function restoreDepth(): void {
  for (let index = 0; index < wornCasters.length; index++)
    wornCasters[index]!.customDepthMaterial = wornMaterials[index];
  truncate(wornCasters, 0);
  truncate(wornMaterials, 0);
}
