import * as THREE from 'three';
import { radToDeg } from '../../godot/math/math.js';
import type { AreaLightShape, PositionalLight } from '../../shaders/spatial/positionalLights.js';
import { AREA_LIGHT_3D_DEFAULTS, LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { godotEnergyOfIntensity } from '../../nodes/3d/lights/shared/lightStrength.js';
import { perObject } from '@textscene/utils/perObject';
import type { SceneLight } from '../../shaders/shadows/directional/lightLists.js';
import { readFogLightDeclaration } from '../fog/fogLightDeclaration.js';
import { readLightSpecularDeclaration } from '../lightSpecular/lightSpecular.js';
import { readLightSizeDeclaration } from '../lightSize/lightSize.js';
import { readLightBakeModeDeclaration } from '../lightBakeMode/lightBakeMode.js';
import { positionalShadowOf } from '../../shaders/shadows/positional/positionalShadowRow.js';
import { surfaceLightCullMask } from './surfaceLight.js';
import type { Writable } from '../../utils/writable.js';
import { lightProjectorRect } from '../lightProjector/lightProjector.js';
import { isPointLight, isSpotLight } from '../../shaders/shadows/isLight.js';
import { readAreaLightFalloff } from '../areaLight/areaLightFalloff.js';
import { areaTexturePlacement } from '../areaLight/areaLightAtlas.js';

type OmniOrSpot = THREE.PointLight | THREE.SpotLight;
type SurfaceLight = OmniOrSpot | THREE.RectAreaLight;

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
function positionalLightOf(light: OmniOrSpot): PositionalLight {
  const shadow = positionalShadowOf(light);
  const projectorRect = lightProjectorRect(light);
  const fog = readFogLightDeclaration(light);
  const row: Writable<PositionalLight> = {
    isSpot: isSpotLight(light),
    transform: light.matrixWorld.clone(),
    energy: godotEnergyOfIntensity(light.intensity),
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
  if (shadow) row.shadow = shadow;
  if (projectorRect) row.projectorRect = projectorRect;
  return row;
}

/** @perFrame */
function areaLightOf(light: THREE.RectAreaLight): PositionalLight {
  const falloff = readAreaLightFalloff(light)!;
  const shadow = positionalShadowOf(light);
  const { rect, maxMipmap } = areaTexturePlacement(light);
  const area: Writable<AreaLightShape> = { size: new THREE.Vector2(light.width, light.height) };
  if (rect.width > 0)
    area.texture = { rect: new THREE.Vector4(rect.x, rect.y, rect.width, rect.height), maxMipmap };
  const row: Writable<PositionalLight> = {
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
  if (shadow) row.shadow = shadow;
  return row;
}

/** Written by `publishScenePositionalLights`, cleared by `releaseScenePositionalLights`. */
const publishedOf = perObject((_scene: THREE.Scene) => ({
  lights: [] as readonly SurfaceLight[],
  /** Built at the first draw of the render, after its shadow pass places each slot. */
  rows: null as readonly PositionalLight[] | null,
}));

/**
 * The visible omni, spot and area lights of a light pass, which the next render's translated surfaces read.
 * @perFrame
 */
export function publishScenePositionalLights(scene: THREE.Scene, lights: readonly SceneLight[]): void {
  const shown: SurfaceLight[] = [];
  for (let index = 0; index < lights.length; index++) {
    const { light, isVisible } = lights[index]!;
    if (isVisible && isSurfaceLight(light)) shown.push(light);
  }
  Object.assign(publishedOf(scene), { lights: shown, rows: null });
}

/**
 * The omni, spot and area lights of the render of `scene` under way: a new array for each render.
 * @perFrame
 */
export function scenePositionalLights(scene: THREE.Scene): readonly PositionalLight[] {
  const published = publishedOf(scene);
  published.rows ??= positionalLightsOf(published.lights);
  return published.rows;
}

/** @perFrame */
function positionalLightsOf(lights: readonly SurfaceLight[]): PositionalLight[] {
  const rows: PositionalLight[] = [];
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    rows.push(isRectAreaLight(light) ? areaLightOf(light) : positionalLightOf(light));
  }
  return rows;
}

/** Clears the lights of `scene` when its light pass stops. */
export function releaseScenePositionalLights(scene: THREE.Scene): void {
  Object.assign(publishedOf(scene), { lights: [], rows: null });
}
