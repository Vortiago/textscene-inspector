import * as THREE from 'three';
import type { DirectionalLight, DirectionalShadow } from '../../shaders/spatial/directionalLights.js';
import { MAX_DIRECTIONAL_LIGHTS } from '../../godot/rendering/lights/directionalShadow.js';
import { directionalShadowOf } from '../../shaders/shadows/directional/directionalShadowRow.js';
import { LIGHT_3D_DEFAULTS, DIRECTIONAL_LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { godotEnergyOfIntensity } from '../../nodes/3d/lights/shared/lightStrength.js';
import { userDataDeclaration } from '../../shaders/shadows/userDataDeclaration.js';
import { perObject } from '@textscene/utils/perObject';
import { isDirectionalLight, type SceneLight } from '../../shaders/shadows/directional/lightLists.js';
import { isDropped } from '../../shaders/shadows/directional/droppedLight.js';
import { shineDirection } from '../fog/fogLights.js';
import { readFogLightDeclaration } from '../fog/fogLightDeclaration.js';
import { readLightSpecularDeclaration } from '../lightSpecular/lightSpecular.js';
import { readLightSizeDeclaration } from '../../shaders/shadows/lightSize.js';
import { readLightBakeModeDeclaration } from '../lightBakeMode/lightBakeMode.js';

/** The light buffer's values that no other declaration of the light carries. */
interface SurfaceLightDeclaration {
  readonly cullMask: number;
  /** False for a Sky Only light, which the light buffer skips (`light_storage.cpp:631`). */
  readonly lightsSurfaces: boolean;
  /** `light_energy` as stored: the intensity also holds the sign, the exposure and the distance fade. */
  readonly lightEnergy?: number;
}

const declaration = userDataDeclaration<SurfaceLightDeclaration>(
  'surfaceLight',
  ({ cullMask, lightsSurfaces }) => typeof cullMask === 'number' && typeof lightsSurfaces === 'boolean'
);

/** The `userData` entry that declares a light's cull mask and Sky Only, to merge into its `userData`. */
export const surfaceLightUserData = declaration.userData;

/** A light that declares none, such as a GLB light, holds Godot's defaults of a DirectionalLight3D. */
const UNDECLARED: SurfaceLightDeclaration = { cullMask: LIGHT_3D_DEFAULTS.cullMask, lightsSurfaces: true };

/**
 * The render layers `light` lights, every layer for a light that declares none.
 * @perFrame
 */
export function surfaceLightCullMask(light: THREE.Light): number {
  return (declaration.read(light) ?? UNDECLARED).cullMask;
}

/** @perFrame */
export function surfaceLightEnergy(light: THREE.Light): number | undefined {
  return declaration.read(light)?.lightEnergy;
}

/** Reads its energy at the draw: the render's exposure scales the intensity after the light pass. */
class SurfaceSun implements DirectionalLight {
  readonly direction: THREE.Vector3;
  readonly color: THREE.Color;
  readonly specular: number;
  readonly size: number;
  readonly bakeMode: number;
  readonly volumetricFogEnergy: number;
  shadow?: DirectionalShadow;

  constructor(
    private readonly light: THREE.DirectionalLight,
    readonly cullMask: number
  ) {
    this.direction = shineDirection(light, new THREE.Vector3()).normalize().negate();
    this.color = light.color.clone();
    this.specular = readLightSpecularDeclaration(light)?.amount ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.specular;
    this.size = readLightSizeDeclaration(light)?.size ?? 0;
    this.bakeMode = readLightBakeModeDeclaration(light)?.bakeMode ?? LIGHT_3D_DEFAULTS.bakeMode;
    this.volumetricFogEnergy =
      readFogLightDeclaration(light)?.energy ?? LIGHT_3D_DEFAULTS.volumetricFogEnergy;
  }

  get energy(): number {
    return godotEnergyOfIntensity(this.light.intensity);
  }
}

/**
 * The three intensity holds the render's exposure, as Godot's energy does (`light_storage.cpp:656-658`).
 * @perFrame
 */
function directionalLightOf(light: THREE.DirectionalLight, cullMask: number): DirectionalLight {
  const sun = new SurfaceSun(light, cullMask);
  const shadow = directionalShadowOf(light);
  if (shadow) sun.shadow = shadow;
  return sun;
}

/** A light whose row the draw builds, with the cull mask its own declaration gives. */
interface PublishedSun {
  readonly light: THREE.DirectionalLight;
  readonly cullMask: number;
}

/** Each scene's suns of its last light pass. Written by `publishSceneSuns`, cleared by `releaseSceneSuns`. */
const publishedSunsOf = perObject((_scene: THREE.Scene) => ({
  lights: [] as readonly PublishedSun[],
  atMostOne: false,
  /** Built at the first `sceneSuns` of the render, so a scene with no lit translated draw builds none. */
  suns: null as readonly DirectionalLight[] | null,
}));

/**
 * A light the fitter dropped past Godot's eighth lights no surface either.
 * @perFrame
 */
export function publishSceneSuns(scene: THREE.Scene, lights: readonly SceneLight[]): void {
  const published: PublishedSun[] = [];
  let held = 0;
  for (let index = 0; index < lights.length; index++) {
    const { light, isVisible } = lights[index]!;
    if (published.length === MAX_DIRECTIONAL_LIGHTS) break;
    if (!isDirectionalLight(light)) continue;
    held++;
    if (!isVisible || isDropped(light)) continue;
    const own = declaration.read(light) ?? UNDECLARED;
    if (own.lightsSurfaces) published.push({ light, cullMask: own.cullMask });
  }
  const pass = publishedSunsOf(scene);
  pass.lights = published;
  pass.suns = null;
  pass.atMostOne = held <= 1;
}

/** @perFrame */
export function sceneHoldsAtMostOneSun(scene: THREE.Scene): boolean {
  return publishedSunsOf(scene).atMostOne;
}

/**
 * The suns the light pass published for the render of `scene` under way, none before its first.
 * @perFrame
 */
export function sceneSuns(scene: THREE.Scene): readonly DirectionalLight[] {
  const published = publishedSunsOf(scene);
  published.suns ??= directionalLightsOf(published.lights);
  return published.suns;
}

/** @perFrame */
function directionalLightsOf(suns: readonly PublishedSun[]): DirectionalLight[] {
  const lights: DirectionalLight[] = [];
  for (let index = 0; index < suns.length; index++)
    lights.push(directionalLightOf(suns[index]!.light, suns[index]!.cullMask));
  return lights;
}

/** The renders under way, the innermost last. Written only by `beginSunRender` and `endSunRender`. */
const scenesInRender: THREE.Scene[] = [];

/** Marks the render of `scene` under way, so a program keyed before its first draw reads its suns. */
export function beginSunRender(scene: THREE.Scene): void {
  // A scene never renders inside its own render: an earlier entry is a render that threw before its end.
  const earlier = scenesInRender.indexOf(scene);
  if (earlier >= 0) scenesInRender.length = earlier;
  scenesInRender.push(scene);
}

/** @perFrame */
export function endSunRender(scene: THREE.Scene): void {
  const index = scenesInRender.lastIndexOf(scene);
  if (index >= 0) scenesInRender.splice(index, 1);
}

/**
 * The suns of the innermost render under way, none outside a render.
 * @perFrame
 */
export function renderedSuns(): readonly DirectionalLight[] {
  const scene = scenesInRender.at(-1);
  return scene ? sceneSuns(scene) : [];
}

/** Clears the suns of `scene` when its light pass stops, as they hold the released split suns' shadows. */
export function releaseSceneSuns(scene: THREE.Scene): void {
  const pass = publishedSunsOf(scene);
  pass.lights = [];
  pass.suns = null;
  pass.atMostOne = false;
}
