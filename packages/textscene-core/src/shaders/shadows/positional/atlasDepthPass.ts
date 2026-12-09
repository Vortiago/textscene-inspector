import type * as THREE from 'three';
import { BackSide, FrontSide, Object3D } from 'three';
import { truncate } from '@textscene/utils/truncate';
import type { AreaShadowLight } from './atlasAreaShadow.js';
import type { AtlasSpotShadow } from './atlasSpotShadow.js';
import type { AtlasOmniShadow } from './atlasOmniShadow.js';
import type { ParaboloidHalfLight } from './dualParaboloidShadow.js';
import { DUAL_PARABOLOID_PASSES } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { DUAL_PARABOLOID_SIDES } from '../../../godot/rendering/lights/positionalShadow.js';
import { isSplitSun, type SplitSunLight } from '../directional/splitSun.js';
import { storedDepthRead } from '../directional/pageStoredDepthRead.js';
import { CAST_OF_DEPTH, sunCasterBias, type AtlasDepthKind } from './atlasDepthKinds.js';
import { shadowPassHooks } from '../shadowPassHooks.js';
import { setPassCast } from '../../pipeline/shadowCasters.js';

/** three's shadow pass as three wrote it, and the shadow map it draws for. */
export interface ThreeShadowPass {
  shadowMap: THREE.WebGLShadowMap;
  draw: THREE.WebGLShadowMap['render'];
}

type SpotShadowLight = THREE.SpotLight & { shadow: AtlasSpotShadow };

/** A light whose casters three projects as it projects them for its own pass. */
export type ProjectedShadowLight = SpotShadowLight | SplitSunLight;

/** The depth of each Dual Paraboloid pass, which bends each vertex onto that pass's paraboloid. */
const PARABOLOID_DEPTHS: readonly AtlasDepthKind[] = ['paraboloid', 'mirroredParaboloid'];

/**
 * three's pass clears the map's `needsUpdate`, so this sets it again: the caller decides the pass draws.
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

const PROJECTED_DEPTHS: readonly AtlasDepthKind[] = [
  'flattenedFloatSun',
  'floatSun',
  'flattenedSun',
  'sun',
  'spot',
];

/** Written only by `drawProjectedShadows`, which empties each group once drawn: no array per frame. */
const lightsWearing: ProjectedShadowLight[][] = PROJECTED_DEPTHS.map(() => []);

const empty = (group: ProjectedShadowLight[]) => truncate(group, 0);

function depthOf(light: ProjectedShadowLight, isFloatRead: boolean): AtlasDepthKind {
  if (!isSplitSun(light)) return 'spot';
  if (light.shadow.flattensNearCasters) return isFloatRead ? 'flattenedFloatSun' : 'flattenedSun';
  return isFloatRead ? 'floatSun' : 'sun';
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
  drawWearing(pass, lights, 'paraboloid', scene, camera);
}

/** An omni light that draws both paraboloids itself, in Dual Paraboloid mode. */
export type DualParaboloidLight = THREE.PointLight & {
  shadow: AtlasOmniShadow & { halfLights: readonly ParaboloidHalfLight[] };
};

/** Written only by `drawDualParaboloidShadows`, which empties it after each pass: no array per frame. */
const halfLights: ParaboloidHalfLight[] = [];

/**
 * Draws both paraboloids; pass 2 culls the other face (`render_forward_clustered.cpp:2806-2808`).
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
      drawWearing(pass, halfLights, PARABOLOID_DEPTHS[paraboloid]!, scene, camera);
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
  depth: AtlasDepthKind,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  if (lights.length === 0) return;
  wear(scene, shadowPassHooks().depthMaterial(depth));
  setPassCast(CAST_OF_DEPTH[depth]);
  try {
    drawBiasedApart(pass, lights, scene, camera);
  } finally {
    setPassCast(null);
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
  const mirror = object.onBeforeShadow === Object3D.prototype.onBeforeShadow ? mirrorThreeCull : mirrorCull;
  if (Array.isArray(material)) material.forEach(mirror);
  else if (material) mirror(material);
}

/**
 * Turns over the face a caster's draw hook keeps: its shadow side, or its own side without one.
 * @perFrame
 */
function mirrorCull(material: THREE.Material): void {
  if (ownShadowSides.has(material)) return;
  ownShadowSides.set(material, material.shadowSide);
  material.shadowSide = oppositeSide(material.shadowSide ?? material.side);
}

/**
 * Turns over the face three's draw keeps: its shadow side, else its side flipped (`WebGLShadowMap.js:51`).
 * @perFrame
 */
function mirrorThreeCull(material: THREE.Material): void {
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
