import type * as THREE from 'three';
import { Object3D } from 'three';
import { StatePerRender } from '../../pipeline/statePerRender.js';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import type { AreaShadowLight } from './atlasAreaShadow.js';
import type { AtlasSpotShadow } from './atlasSpotShadow.js';
import type { AtlasOmniShadow } from './atlasOmniShadow.js';
import type { ParaboloidHalfLight } from './dualParaboloidShadow.js';
import { DUAL_PARABOLOID_PASSES } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { isSplitSun, type SplitSunLight } from '../directional/splitSun.js';
import { storedDepthRead } from '../directional/pageStoredDepthRead.js';
import { CAST_OF_DEPTH, sunCasterBias, type AtlasDepthKind } from './atlasDepthKinds.js';
import { shadowPassHooks } from '../shadowPassHooks.js';
import { oppositeSide, passCastNow, setPassCast } from '../../pipeline/shadowCasters.js';

/** three's shadow pass as three wrote it, and the shadow map it draws for. */
export interface ThreeShadowPass {
  shadowMap: THREE.WebGLShadowMap;
  casters: readonly THREE.Object3D[];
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
  const { lightsWearing } = groups.now();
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

// A caster hook can draw another lit scene. Each pass keeps its own groups until it returns.
const groups = new StatePerRender(() => ({
  materialFor: perObject((source: THREE.Material) => source.clone()),
  lightsWearing: PROJECTED_DEPTHS.map((): ProjectedShadowLight[] => []),
  halfLights: [] as ParaboloidHalfLight[],
  unbiasedLights: [] as AtlasLight[],
  biasedLight: [] as AtlasLight[],
  wornCasters: [] as THREE.Object3D[],
  wornMaterials: [] as (THREE.Material | undefined)[],
}));

const outermost = groups.now();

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
  const { halfLights } = groups.now();
  for (let paraboloid = 0; paraboloid < DUAL_PARABOLOID_PASSES.length; paraboloid++) {
    for (let index = 0; index < lights.length; index++)
      halfLights.push(lights[index]!.shadow.halfLights[paraboloid]!);
    try {
      drawWearing(pass, halfLights, PARABOLOID_DEPTHS[paraboloid]!, scene, camera);
    } finally {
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
  const previous = passCastNow();
  const material = shadowPassHooks().depthMaterial(depth);
  // Three writes side, textures and draw modes before onBeforeShadow (WebGLShadowMap.js:480-504).
  const owner = groups.now();
  const current = owner === outermost ? material : owner.materialFor(material);
  wear(pass, current, CAST_OF_DEPTH[depth].paraboloidSide === -1);
  setPassCast(CAST_OF_DEPTH[depth]);
  try {
    drawBiasedApart(pass, lights, scene, camera);
  } finally {
    setPassCast(previous);
    restoreDepth();
  }
}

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
  const { unbiasedLights, biasedLight } = groups.now();
  const previous = sunCasterBias.value;
  sunCasterBias.value = 0;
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
    sunCasterBias.value = previous;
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
  groups.enter();
  try {
    draw(lights, scene, camera);
  } finally {
    groups.leave();
  }
}

/**
 * Only a caster without a hook needs its cull turned over here for the mirrored half.
 * @perFrame
 */
function wear(pass: ThreeShadowPass, depth: THREE.Material, mirrorsCull: boolean): void {
  const { wornCasters, wornMaterials } = groups.now();
  const { casters } = pass;
  for (let i = 0; i < casters.length; i++) {
    const object = casters[i]!;
    if (!object.castShadow) continue;
    wornCasters.push(object);
    wornMaterials.push(object.customDepthMaterial);
    object.customDepthMaterial = depth;
    if (mirrorsCull && object.onBeforeShadow === Object3D.prototype.onBeforeShadow)
      object.onBeforeShadow = turnThreeCullOver;
  }
}

/**
 * Turns over the face three's draw keeps (`WebGLShadowMap.js:51`), on the depth three sets for each draw.
 * @perFrame
 */
const turnThreeCullOver: THREE.Object3D['onBeforeShadow'] = (_r, _o, _c, _s, _g, depthMaterial) => {
  depthMaterial.side = oppositeSide(depthMaterial.side);
};

/** @perFrame */
function restoreDepth(): void {
  const { wornCasters, wornMaterials } = groups.now();
  for (let index = 0; index < wornCasters.length; index++) {
    const caster = wornCasters[index]!;
    caster.customDepthMaterial = wornMaterials[index];
    if (caster.onBeforeShadow === turnThreeCullOver)
      caster.onBeforeShadow = Object3D.prototype.onBeforeShadow;
  }
  truncate(wornCasters, 0);
  truncate(wornMaterials, 0);
}
