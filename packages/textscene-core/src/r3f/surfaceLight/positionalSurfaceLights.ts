import * as THREE from 'three';
import { radToDeg } from '../../godot/math/math.js';
import type { PositionalLight, PositionalShadow } from '../../shaders/spatial/positionalLights.js';
import { LIGHT_3D_DEFAULTS, SPOT_LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { godotEnergyOfIntensity } from '../../nodes/3d/lights/shared/lightStrength.js';
import { perObject } from '@textscene/utils/perObject';
import type { SceneLight } from '../directionalShadow/lightLists.js';
import { readFogLightDeclaration } from '../fog/fogLightDeclaration.js';
import { readLightSpecularDeclaration } from '../lightSpecular/lightSpecular.js';
import { readLightSizeDeclaration } from '../lightSize/lightSize.js';
import { readLightBakeModeDeclaration } from '../lightBakeMode/lightBakeMode.js';
import { readPositionalShadowDeclaration } from '../positionalShadow/declaration.js';
import { AtlasOmniShadow } from '../positionalShadow/atlasOmniShadow.js';
import { AtlasSpotShadow } from '../positionalShadow/atlasSpotShadow.js';
import { lightPoseMatrix } from '../positionalShadow/lightPose.js';
import { positionalShadowAtlas } from '../positionalShadow/shadowAtlasTarget.js';
import { surfaceLightCullMask } from './surfaceLight.js';
import { lightProjectorRect } from '../lightProjector/lightProjector.js';

type OmniOrSpot = THREE.PointLight | THREE.SpotLight;

function isOmniOrSpot(light: THREE.Light): light is OmniOrSpot {
  return (light as THREE.PointLight).isPointLight === true || (light as THREE.SpotLight).isSpotLight === true;
}

const classDefaults = (light: OmniOrSpot) =>
  (light as THREE.SpotLight).isSpotLight === true ? SPOT_LIGHT_3D_DEFAULTS : LIGHT_3D_DEFAULTS;

/** The atlas rect of a slot `x, y, size` texels, in units of the atlas texture. */
function slotRect(x: number, y: number, size: number): THREE.Vector4 {
  const side = positionalShadowAtlas().width;
  return new THREE.Vector4(x / side, y / side, size / side, size / side);
}

/** The light's shadow in its slot of this render, or nothing for a light without one. */
function shadowOf(light: OmniOrSpot): PositionalShadow | undefined {
  const { shadow } = light;
  const declaration = readPositionalShadowDeclaration(light);
  const isSlotted = shadow instanceof AtlasOmniShadow || shadow instanceof AtlasSpotShadow;
  if (!light.castShadow || !declaration || !isSlotted || !shadow.slot) return undefined;
  const { slot } = shadow;
  const common = {
    opacity: shadow.intensity,
    normalBias: declaration.normalBias,
    bias: declaration.bias ?? classDefaults(light).shadowBias,
    transmittanceBias: declaration.transmittanceBias ?? LIGHT_3D_DEFAULTS.shadowTransmittanceBias,
    blur: declaration.blur ?? LIGHT_3D_DEFAULTS.shadowBlur,
    atlasRect: slotRect(slot.x, slot.y, slot.size),
    slotTexels: slot.size,
  };
  if (shadow instanceof AtlasSpotShadow)
    return {
      ...common,
      lightToWorld: shadow.camera.matrixWorld.clone(),
      projection: shadow.camera.projectionMatrix.clone(),
    };
  return {
    ...common,
    lightToWorld: lightPoseMatrix(light, new THREE.Matrix4()),
    ...(slot.paraboloidStep && { paraboloidStep: slot.paraboloidStep }),
  };
}

/** The three intensity holds the render's exposure and the distance fade, as Godot's energy does. */
function positionalLightOf(light: OmniOrSpot): PositionalLight {
  const isSpot = (light as THREE.SpotLight).isSpotLight === true;
  const shadow = shadowOf(light);
  const projectorRect = lightProjectorRect(light);
  return {
    isSpot,
    transform: light.matrixWorld.clone(),
    energy: godotEnergyOfIntensity(light.intensity),
    color: light.color.clone(),
    range: light.distance,
    // three's decay holds Godot's distance attenuation exponent (`OmniLight3D`, `SpotLight3D`).
    attenuation: light.decay,
    spotAngle: isSpot ? radToDeg((light as THREE.SpotLight).angle) : LIGHT_3D_DEFAULTS.spotAngle,
    spotAttenuation:
      readFogLightDeclaration(light)?.spotAngleAttenuation ?? LIGHT_3D_DEFAULTS.spotAngleAttenuation,
    size: readLightSizeDeclaration(light)?.size ?? LIGHT_3D_DEFAULTS.size,
    // The declaration holds `specular_amount`, twice `light_specular` (`light_storage.cpp:891`).
    specular: (readLightSpecularDeclaration(light)?.amount ?? LIGHT_3D_DEFAULTS.specular * 2) / 2,
    cullMask: surfaceLightCullMask(light),
    bakeMode: readLightBakeModeDeclaration(light)?.bakeMode ?? LIGHT_3D_DEFAULTS.bakeMode,
    volumetricFogEnergy: readFogLightDeclaration(light)?.energy ?? LIGHT_3D_DEFAULTS.volumetricFogEnergy,
    ...(shadow && { shadow }),
    ...(projectorRect && { projectorRect }),
  };
}

/** Written by `publishScenePositionalLights`, cleared by `releaseScenePositionalLights`. */
const publishedOf = perObject((_scene: THREE.Scene) => ({
  lights: [] as readonly OmniOrSpot[],
  /** Built at the first draw of the render, after its shadow pass places each slot. */
  rows: null as readonly PositionalLight[] | null,
}));

/** The visible omni and spot lights of a light pass, which the next render's translated surfaces read. */
export function publishScenePositionalLights(scene: THREE.Scene, lights: readonly SceneLight[]): void {
  const shown: OmniOrSpot[] = [];
  for (const { light, isVisible } of lights) if (isVisible && isOmniOrSpot(light)) shown.push(light);
  Object.assign(publishedOf(scene), { lights: shown, rows: null });
}

/** The omni and spot lights of the render of `scene` under way: a new array for each render. */
export function scenePositionalLights(scene: THREE.Scene): readonly PositionalLight[] {
  const published = publishedOf(scene);
  published.rows ??= published.lights.map(positionalLightOf);
  return published.rows;
}

/** Clears the lights of `scene` when its light pass stops. */
export function releaseScenePositionalLights(scene: THREE.Scene): void {
  Object.assign(publishedOf(scene), { lights: [], rows: null });
}
