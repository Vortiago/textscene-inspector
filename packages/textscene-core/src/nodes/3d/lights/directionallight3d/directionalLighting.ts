import type { DirectionalLight3DProperties } from './types';
import { DIRECTIONAL_LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';
import {
  directionalLightDrawsInSky,
  directionalLightLightsSurfaces,
} from '../../../../godot/rendering/lights/directionalLightSkyMode';
import { skyLightUserData } from '../../../../r3f/sky/skyLight';
import { lightSizeUserData } from '../../../../shaders/shadows/lightSize';
import { directionalLightSize } from '../../../../godot/rendering/lights/directionalSoftShadow';
import { degToRad } from '../../../../godot/math/math';
import { surfaceLightUserData } from '../../../../r3f/surfaceLight/surfaceLight';
import { lightIntensity, signedLightEnergy } from '../shared/lightStrength';

/** A Sky Only sun keeps its energy for the sky but takes no slot in the surface light buffer. */
export function directionalLighting(
  properties: Pick<
    DirectionalLight3DProperties,
    | 'sky_mode'
    | 'light_angular_distance'
    | 'light_cull_mask'
    | 'light_energy'
    | 'light_intensity'
    | 'light_negative'
  >,
  physical: boolean
) {
  const mode = properties.sky_mode ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.skyMode;
  const lightsSurfaces = directionalLightLightsSurfaces(mode);
  const strength = lightIntensity(properties, 'DirectionalLight3D', physical);
  const angle = properties.light_angular_distance ?? DIRECTIONAL_LIGHT_3D_DEFAULTS.size;
  return {
    intensity: lightsSurfaces ? strength : 0,
    userData: {
      ...skyLightUserData({
        drawsInSky: directionalLightDrawsInSky(mode),
        energy: physical ? strength : signedLightEnergy(properties),
        // sky.cpp:1096-1097 reads LIGHT_PARAM_SIZE as an angle in radians.
        size: degToRad(angle),
      }),
      ...lightSizeUserData(directionalLightSize(angle)),
      ...surfaceLightUserData({ lightsSurfaces, cullMask: properties.light_cull_mask }),
    },
  };
}
