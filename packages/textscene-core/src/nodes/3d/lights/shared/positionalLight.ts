/** What an omni or spot light draws with: its intensity, shadow opacity and `userData`, faded by distance. */

import { useMemo, type RefObject } from 'react';
import { visualLayersUserData } from '../../../../r3f/visualLayers';
import type * as THREE from 'three';
import { fogLightUserData } from '../../../../r3f/fog/fogLightDeclaration';
import { useLightDistanceFade } from './lightDistanceFade';
import {
  lightFogEnergy,
  lightShadowOpacity,
  positionalLightSpecularAmount,
  lightIntensity,
} from './lightStrength';
import { lightSpecularUserData } from '../../../../r3f/lightSpecular/lightSpecular';
import { lightBakeModeUserData } from '../../../../r3f/lightBakeMode/lightBakeMode';
import { lightSizeUserData } from '../../../../shaders/shadows/lightSize';
import { LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';
import { usePositionalShadowUserData } from './positionalShadowDeclaration';
import { surfaceLightUserData } from '../../../../r3f/surfaceLight/surfaceLight';
import { lightProjectorUserData } from '../../../../r3f/lightProjector/lightProjector';
import { positionalShadowNear } from '../../../../godot/rendering/lights/positionalShadow';
import { lightBufferRange } from '../../../../godot/rendering/lights/lightBufferRange';
import type { PositionalLightProperties } from './types';

interface PositionalLight {
  intensity: number;
  shadowOpacity: number;
  userData: Record<string, unknown>;
}

/** The light in `lightRef` as `properties` and its held `projector` set it, with its distance fade. */
export function usePositionalLight(
  type: 'OmniLight3D' | 'SpotLight3D',
  physical: boolean,
  lightRef: RefObject<THREE.PointLight | THREE.SpotLight | null>,
  properties: PositionalLightProperties & { omni_shadow_mode?: number },
  projector: THREE.Texture | null,
  spotAngleAttenuation?: number
): PositionalLight {
  const intensity = lightIntensity(properties, type, physical);
  const shadowOpacity = lightShadowOpacity(properties);
  useLightDistanceFade(lightRef, properties, { intensity, shadowOpacity });
  const shadowUserData = usePositionalShadowUserData(properties);
  const fogEnergy = lightFogEnergy(properties);
  const specularAmount = positionalLightSpecularAmount(properties);
  const size = properties.light_size ?? LIGHT_3D_DEFAULTS.size;
  const userData = useMemo(
    () => ({
      ...shadowUserData,
      ...fogLightUserData({ energy: fogEnergy, spotAngleAttenuation }),
      ...lightSpecularUserData(specularAmount),
      ...lightSizeUserData(size),
      ...lightBakeModeUserData(properties.light_bake_mode),
      ...visualLayersUserData(properties.layers),
      ...surfaceLightUserData({
        cullMask: properties.light_cull_mask,
        lightsSurfaces: true,
        lightEnergy: properties.light_energy,
      }),
      ...lightProjectorUserData(projector),
    }),
    [
      projector,
      shadowUserData,
      fogEnergy,
      spotAngleAttenuation,
      specularAmount,
      size,
      properties.light_bake_mode,
      properties.layers,
      properties.light_cull_mask,
      properties.light_energy,
    ]
  );
  return { intensity, shadowOpacity, userData };
}

/**
 * The reach and shadow camera planes of an omni or spot light of range `range`. The range is floored
 * as the shader's falloff and shadow lookup read it, since three takes a distance of 0 as no cutoff.
 */
export function positionalLightRange(range: number): {
  distance: number;
  shadowNear: number;
  shadowFar: number;
} {
  const distance = lightBufferRange(range);
  return { distance, shadowNear: positionalShadowNear(distance), shadowFar: distance };
}
