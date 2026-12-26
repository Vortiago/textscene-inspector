import type * as THREE from 'three';
import { LIGHT_3D_DEFAULTS } from '../../godot/scene/light.js';
import { positionalShadowNear } from '../../godot/rendering/lights/positionalShadow.js';
import { lightBufferRange } from '../../godot/rendering/lights/lightBufferRange.js';
import { degToRad } from '../../godot/math/math.js';
import type { RenderingMethod } from '../preprocessor/renderingMethod.js';
import { directionalShadowUserData } from './directional/declaration.js';
import {
  directionalShadowDeclaration,
  type DirectionalShadowProperties,
} from './directional/godotShadowDeclaration.js';
import { positionalShadowUserData } from './positional/declaration.js';
import {
  positionalShadowDeclaration,
  type PositionalShadowProperties,
} from './positional/godotShadowDeclaration.js';
import { omniShadowBias, spotShadowBias } from './shadowBias.js';
import { DEFAULT_SHADOW_QUALITY, type ShadowQuality } from '../../godot/rendering/lights/softShadowKernel.js';
import { isSpotLight } from './isLight.js';
import { lightSizeUserData } from './lightSize.js';

/** `shadow_opacity`, which every Light3D carries. */
interface ShadowOpacity {
  readonly shadow_opacity?: number;
}

/** Declares a DirectionalLight3D's shadow on `sun` at `quality`, for `fitGodotShadows` to fit. */
export function declareSunShadow(
  sun: THREE.DirectionalLight,
  properties: DirectionalShadowProperties & ShadowOpacity,
  renderingMethod: RenderingMethod = 'forward_plus',
  quality: ShadowQuality = DEFAULT_SHADOW_QUALITY
): void {
  const declaration = directionalShadowDeclaration(properties, renderingMethod, quality.radius);
  Object.assign(sun.userData, directionalShadowUserData(declaration));
  // A mode with no split casts nothing, as Godot sets up no shadow map for it.
  sun.castShadow = declaration.sharesAtlas && declaration.splitCount > 0;
  sun.shadow.intensity = properties.shadow_opacity ?? LIGHT_3D_DEFAULTS.shadowOpacity;
}

/** The range and cone of an omni or spot light, which its shadow camera reads. */
interface LightReach {
  readonly omni_range?: number;
  readonly spot_range?: number;
  readonly spot_angle?: number;
}

/** Declares an omni or spot light's shadow on `light` at a quality's `radius`, with its reach and cone. */
export function declarePositionalShadow(
  light: THREE.PointLight | THREE.SpotLight,
  properties: PositionalShadowProperties & ShadowOpacity & LightReach & { readonly shadow_enabled: boolean },
  { radius }: ShadowQuality = DEFAULT_SHADOW_QUALITY
): void {
  const isSpot = isSpotLight(light);
  light.distance = lightBufferRange(
    (isSpot ? properties.spot_range : properties.omni_range) ?? LIGHT_3D_DEFAULTS.range
  );
  if (isSpot) light.angle = degToRad(properties.spot_angle ?? LIGHT_3D_DEFAULTS.spotAngle);
  Object.assign(
    light.userData,
    positionalShadowUserData(positionalShadowDeclaration(properties, radius)),
    lightSizeUserData(properties.light_size ?? LIGHT_3D_DEFAULTS.size)
  );
  light.castShadow = properties.shadow_enabled;
  light.shadow.intensity = properties.shadow_opacity ?? LIGHT_3D_DEFAULTS.shadowOpacity;
  light.shadow.camera.near = positionalShadowNear(light.distance);
  light.shadow.camera.far = light.distance;
  light.shadow.bias = isSpot ? spotShadowBias(properties, radius) : omniShadowBias(properties.shadow_bias);
}
