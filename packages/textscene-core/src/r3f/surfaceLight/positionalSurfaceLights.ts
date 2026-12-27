import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { radToDeg } from '../../godot/math/math.js';
import {
  RenderLightPairs,
  type AreaLightShape,
  type PositionalLight,
} from '../../shaders/spatial/positionalLights.js';
import { MAX_LIGHTS_PER_OBJECT } from '../../godot/rendering/forwardLimits.js';
import { AREA_LIGHT_3D_DEFAULTS, LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { godotEnergyOfIntensity } from '../../nodes/3d/lights/shared/lightStrength.js';
import { perObject } from '@textscene/utils/perObject';
import type { HeldLights } from '../../shaders/spatial/packedSpecialisation.js';
import { fitsClusterMasks } from '../../shaders/spatial/cluster/maskLimits.js';
import type { SceneLight } from '../../shaders/shadows/directional/lightLists.js';
import { readFogLightDeclaration } from '../fog/fogLightDeclaration.js';
import { readLightSpecularDeclaration } from '../lightSpecular/lightSpecular.js';
import { readLightSizeDeclaration } from '../../shaders/shadows/lightSize.js';
import { readLightBakeModeDeclaration } from '../lightBakeMode/lightBakeMode.js';
import { positionalShadowOf } from '../../shaders/shadows/positional/positionalShadowRow.js';
import { countBefore, rankRows } from './pairingOrder.js';
import { surfaceLightCullMask, surfaceLightEnergy } from './surfaceLight.js';
import type { Writable } from '../../utils/writable.js';
import { lightProjectorRect, lightProjectorPlacement } from '../lightProjector/lightProjector.js';
import { isPointLight, isSpotLight } from '../../shaders/shadows/isLight.js';
import { readAreaLightFalloff } from '../areaLight/areaLightFalloff.js';
import { areaTexturePlacement } from '../areaLight/areaLightAtlas.js';
import { jobUploadsOf } from '../frameProfile/frameProfile.js';
import type { JobUploads } from '../frameProfile/jobUploads.js';
import type { JobDelivery } from '../../workers/jobTrace.js';

type OmniOrSpot = THREE.PointLight | THREE.SpotLight;
type SurfaceLight = OmniOrSpot | THREE.RectAreaLight;

export interface SurfaceLightRow extends PositionalLight {
  source?: JobDelivery;
}

/** @perFrame */
function isRectAreaLight(light: THREE.Light): light is THREE.RectAreaLight {
  return (light as Partial<THREE.RectAreaLight>).isRectAreaLight === true;
}

/**
 * A rect area light without a falloff, such as a GLB light, is no AreaLight3D and lights nothing.
 * @perFrame
 */
function isSurfaceLight(light: THREE.Light): light is SurfaceLight {
  if (isRectAreaLight(light)) return readAreaLightFalloff(light) !== null;
  return isPointLight(light) || isSpotLight(light);
}

/**
 * The three intensity holds the render's exposure and the distance fade, as Godot's energy does.
 * @perFrame
 */
function positionalLightOf(light: OmniOrSpot): SurfaceLightRow {
  const projectorRect = lightProjectorRect(light);
  const fog = readFogLightDeclaration(light);
  const row: Writable<PositionalLight> = {
    isSpot: isSpotLight(light),
    transform: light.matrixWorld.clone(),
    energy: godotEnergyOfIntensity(light.intensity),
    lightEnergy: surfaceLightEnergy(light),
    color: light.color.clone(),
    range: light.distance,
    // three's decay holds Godot's distance attenuation exponent (`OmniLight3D`, `SpotLight3D`).
    attenuation: light.decay,
    spotAngle: isSpotLight(light) ? radToDeg(light.angle) : LIGHT_3D_DEFAULTS.spotAngle,
    spotAttenuation: fog?.spotAngleAttenuation ?? LIGHT_3D_DEFAULTS.spotAngleAttenuation,
    size: readLightSizeDeclaration(light)?.size ?? LIGHT_3D_DEFAULTS.size,
    // The declaration holds `specular_amount`, twice `light_specular` (`light_storage.cpp:891`).
    specular: (readLightSpecularDeclaration(light)?.amount ?? LIGHT_3D_DEFAULTS.specular * 2) / 2,
    cullMask: surfaceLightCullMask(light),
    bakeMode: readLightBakeModeDeclaration(light)?.bakeMode ?? LIGHT_3D_DEFAULTS.bakeMode,
    volumetricFogEnergy: fog?.energy ?? LIGHT_3D_DEFAULTS.volumetricFogEnergy,
  };
  if (projectorRect) row.projectorRect = projectorRect;
  return row;
}

/** @perFrame */
function areaLightOf(light: THREE.RectAreaLight): SurfaceLightRow {
  const falloff = readAreaLightFalloff(light)!;
  const { rect, maxMipmap } = areaTexturePlacement(light);
  const area: Writable<AreaLightShape> = { size: new THREE.Vector2(light.width, light.height) };
  if (rect.width > 0)
    area.texture = { rect: new THREE.Vector4(rect.x, rect.y, rect.width, rect.height), maxMipmap };
  return {
    isSpot: false,
    area,
    transform: light.matrixWorld.clone(),
    energy: godotEnergyOfIntensity(light.intensity),
    color: light.color.clone(),
    range: falloff.range,
    attenuation: falloff.attenuation,
    spotAngle: AREA_LIGHT_3D_DEFAULTS.spotAngle,
    spotAttenuation: AREA_LIGHT_3D_DEFAULTS.spotAngleAttenuation,
    size: readLightSizeDeclaration(light)?.size ?? AREA_LIGHT_3D_DEFAULTS.size,
    specular: falloff.specular,
    cullMask: surfaceLightCullMask(light),
    bakeMode: readLightBakeModeDeclaration(light)?.bakeMode ?? AREA_LIGHT_3D_DEFAULTS.bakeMode,
    volumetricFogEnergy: readFogLightDeclaration(light)?.energy ?? AREA_LIGHT_3D_DEFAULTS.volumetricFogEnergy,
  };
}

/** Publish sets the lights, and each reader below sets its own cache from them. Release clears all. */
class PublishedLights {
  readonly lights: SurfaceLight[] = [];
  held: Writable<HeldLights> | undefined;
  omniCount = 0;
  spotCount = 0;
  areaCount = 0;
  /** The rows as the list sort pairs them. The first draw adds each shadow slot and makes them `rows`. */
  unplaced: SurfaceLightRow[] | null = null;
  rows: readonly PositionalLight[] | null = null;
  readonly pairs = new RenderLightPairs();
  readonly sortPairs = new RenderLightPairs();
  /** How many of `lights` precede each object, written as `sceneLightsBefore` ranks the rows. */
  readonly lightsBefore = new WeakMap<THREE.Object3D, number>();

  /** @perFrame */
  hold(lights: readonly SceneLight[]): void {
    let count = 0;
    let omni = 0;
    let spot = 0;
    let area = 0;
    for (let index = 0; index < lights.length; index++) {
      const { light, isVisible } = lights[index]!;
      if (isPointLight(light)) omni++;
      else if (isSpotLight(light)) spot++;
      else if (isRectAreaLight(light)) area++;
      if (isVisible && isSurfaceLight(light)) this.lights[count++] = light;
    }
    this.held ??= { omni: false, spot: false };
    this.held.omni = omni > 0;
    this.held.spot = spot > 0;
    this.omniCount = omni;
    this.spotCount = spot;
    this.areaCount = area;
    truncate(this.lights, count);
    this.unplaced = this.rows = null;
  }
}

const publishedOf = perObject((_scene: THREE.Scene) => new PublishedLights());

/**
 * The visible omni, spot and area lights of a light pass, which the next render's translated surfaces read.
 * @perFrame
 */
export function publishScenePositionalLights(scene: THREE.Scene, lights: readonly SceneLight[]): void {
  publishedOf(scene).hold(lights);
}

/**
 * Each render gets new rows on its first draw, after the shadow pass has placed every slot.
 * @perFrame
 */
export function scenePositionalLights(
  scene: THREE.Scene,
  gl?: THREE.WebGLRenderer
): readonly PositionalLight[] {
  const published = publishedOf(scene);
  if (published.rows) return published.rows;
  const rows = (published.unplaced ??= positionalLightsOf(published.lights));
  placeShadows(rows, published.lights);
  const jobs = gl && jobUploadsOf(gl);
  if (jobs) sourceTextures(rows, published.lights, jobs);
  return (published.rows = rows);
}

/** @perFrame */
export function sceneHeldLights(scene: THREE.Scene): HeldLights | undefined {
  return publishedOf(scene).held;
}

/**
 * Every held element counts before visibility filtering. An unpublished light list has no bound.
 * @perFrame
 */
export function sceneFitsClusterMasks(scene: THREE.Scene, decals: number, probes: number): boolean {
  const { held, omniCount, spotCount, areaCount } = publishedOf(scene);
  return held !== undefined && fitsClusterMasks(omniCount, spotCount, areaCount, decals, probes);
}

/**
 * How many rows of `scene` precede `object`, once each has its rank. Zero while every object takes all.
 * @perFrame
 */
export function sceneLightsBefore(scene: THREE.Scene, object: THREE.Object3D): number {
  const { unplaced, lights, lightsBefore } = publishedOf(scene);
  if (!unplaced || unplaced.length <= MAX_LIGHTS_PER_OBJECT) return 0;
  if (unplaced[0]!.pairingRank === undefined) {
    rankRows(unplaced);
    countBefore(lights, scene, lightsBefore);
  }
  return lightsBefore.get(object) ?? 0;
}

/** @perFrame */
export function sceneLightPairs(scene: THREE.Scene): RenderLightPairs {
  const published = publishedOf(scene);
  if (published.pairs.rows !== published.rows) published.pairs.update(scenePositionalLights(scene));
  return published.pairs;
}

/** @perFrame */
function positionalLightsOf(lights: readonly SurfaceLight[]): SurfaceLightRow[] {
  const rows: SurfaceLightRow[] = [];
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    rows.push(isRectAreaLight(light) ? areaLightOf(light) : positionalLightOf(light));
  }
  return rows;
}

/** @perFrame */
function placeShadows(rows: readonly Writable<SurfaceLightRow>[], lights: readonly SurfaceLight[]): void {
  for (let index = 0; index < rows.length; index++) {
    const shadow = positionalShadowOf(lights[index]!);
    if (shadow) rows[index]!.shadow = shadow;
  }
}

/** @perFrame */
function sourceTextures(
  rows: readonly SurfaceLightRow[],
  lights: readonly SurfaceLight[],
  jobs: JobUploads
): void {
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    const light = lights[index]!;
    if (row.projectorRect || row.area?.texture)
      row.source = jobs.source(row.area ? areaTexturePlacement(light) : lightProjectorPlacement(light));
  }
}

/**
 * The pairs the list sort reads, before the shadow pass has placed any slot.
 * @perFrame
 */
export function sortLightPairs(scene: THREE.Scene): RenderLightPairs {
  const published = publishedOf(scene);
  const rows = (published.unplaced ??= positionalLightsOf(published.lights));
  if (published.sortPairs.rows !== rows) published.sortPairs.update(rows);
  return published.sortPairs;
}

/** Clears the lights of `scene` when its light pass stops. */
export function releaseScenePositionalLights(scene: THREE.Scene): void {
  const published = publishedOf(scene);
  published.hold([]);
  published.held = undefined;
  published.unplaced = [];
  published.rows = published.unplaced;
  published.pairs.update(published.rows);
  published.sortPairs.update(published.unplaced);
}
