/**
 * Draws spot lights, split suns and area lights into their atlases, through three's own shadow pass
 * with those lights alone. three's pass takes care of the casters' cull, their draw hooks and the slot's
 * viewport and clear. Its depth material is private, so each caster wears the atlas's depth material
 * as its own `customDepthMaterial` for the draw (r187 `WebGLShadowMap.js:435-439`), which also writes the
 * depth into the atlas's colour for the blocker search.
 */

import type * as THREE from 'three';
import { BackSide, FrontSide } from 'three';
import { truncate } from '@textscene/utils/truncate';
import type { AreaShadowLight } from './atlasAreaShadow.js';
import type { AtlasSpotShadow } from './atlasSpotShadow.js';
import type { AtlasOmniShadow } from './atlasOmniShadow.js';
import type { ParaboloidHalfLight } from './dualParaboloidShadow.js';
import { DUAL_PARABOLOID_PASSES } from '../../godot/rendering/lights/positionalShadowAtlas.js';
import { DUAL_PARABOLOID_SIDES } from '../../godot/rendering/lights/positionalShadow.js';
import { isSplitSun, type SplitSunLight } from '../directionalShadow/splitSun.js';
import { storedDepthRead } from '../directionalShadow/storedDepthRead.js';
import {
  AtlasDepthMaterial,
  FlattenedAtlasDepthMaterial,
  FlattenedFloatAtlasDepthMaterial,
  FloatAtlasDepthMaterial,
  MirroredParaboloidDepthMaterial,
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

/** The depth material of each Dual Paraboloid pass, which bends each vertex onto that pass's paraboloid. */
const paraboloidDepths = [areaDepth, new MirroredParaboloidDepthMaterial()];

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

/** An omni light that draws both paraboloids itself, in Dual Paraboloid mode. */
export type DualParaboloidLight = THREE.PointLight & {
  shadow: AtlasOmniShadow & { halfLights: readonly ParaboloidHalfLight[] };
};

/** Written only by `drawDualParaboloidShadows`, which empties it after each pass: no array per frame. */
const halfLights: ParaboloidHalfLight[] = [];

/**
 * Draws each light's two paraboloids, one pass each, as `drawProjectedShadows` does. The second pass
 * turns z over, so it culls the other face (`render_forward_clustered.cpp:2806-2808`).
 * @perFrame
 */
export function drawDualParaboloidShadows(
  pass: ThreeShadowPass,
  lights: readonly DualParaboloidLight[],
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (lights.length === 0) return;
  for (let paraboloid = 0; paraboloid < DUAL_PARABOLOID_PASSES.length; paraboloid++) {
    for (let index = 0; index < lights.length; index++)
      halfLights.push(lights[index]!.shadow.halfLights[paraboloid]!);
    mirrorsCull = DUAL_PARABOLOID_SIDES[paraboloid]! < 0;
    try {
      drawWearing(pass, halfLights, paraboloidDepths[paraboloid]!, scene, camera);
    } finally {
      mirrorsCull = false;
      truncate(halfLights, 0);
    }
  }
}

type AtlasLight = ProjectedShadowLight | AreaShadowLight | ParaboloidHalfLight;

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

/** Written only by `wear`, and emptied by `restoreDepth`. */
const wornCasters: THREE.Object3D[] = [];
const wornMaterials: (THREE.Material | undefined)[] = [];
/** Written only by `wear`: the depth material `wearCaster` puts on a caster. */
let wornDepth: THREE.Material;

/** @perFrame */
function wear(scene: THREE.Object3D, depth: THREE.Material): void {
  wornDepth = depth;
  scene.traverse(wearCaster);
}

/** Written only by `drawDualParaboloidShadows`: true while a pass turns z over. */
let mirrorsCull = false;

/** Written only by `mirrorCull`: each caster material's own shadow side, which `restoreDepth` puts back. */
const ownShadowSides = new Map<THREE.Material, THREE.Side | null>();

/** @perFrame */
function wearCaster(object: THREE.Object3D): void {
  if (!object.castShadow) return;
  wornCasters.push(object);
  wornMaterials.push(object.customDepthMaterial);
  object.customDepthMaterial = wornDepth;
  if (!mirrorsCull) return;
  const { material } = object as THREE.Mesh;
  if (Array.isArray(material)) material.forEach(mirrorCull);
  else if (material) mirrorCull(material);
}

/**
 * Turns over the face three's pass culls for `material`: three culls `shadowSide`, or the face
 * opposite `side` (r187 `WebGLShadowMap.js:466-470`).
 * @perFrame
 */
function mirrorCull(material: THREE.Material): void {
  if (ownShadowSides.has(material)) return;
  ownShadowSides.set(material, material.shadowSide);
  material.shadowSide = material.shadowSide === null ? material.side : oppositeSide(material.shadowSide);
}

function oppositeSide(side: THREE.Side): THREE.Side {
  if (side === FrontSide) return BackSide;
  return side === BackSide ? FrontSide : side;
}

/** @perFrame */
function restoreDepth(): void {
  for (let index = 0; index < wornCasters.length; index++)
    wornCasters[index]!.customDepthMaterial = wornMaterials[index];
  truncate(wornCasters, 0);
  truncate(wornMaterials, 0);
  ownShadowSides.forEach(restoreShadowSide);
  ownShadowSides.clear();
}

function restoreShadowSide(side: THREE.Side | null, material: THREE.Material): void {
  material.shadowSide = side;
}
