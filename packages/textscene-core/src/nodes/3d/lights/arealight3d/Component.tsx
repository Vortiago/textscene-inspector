/**
 * <AreaLight3D>: a three.js RectAreaLight sized from `area_size`, which the patched chunks shade
 * with Godot's area light (`r3f/areaLight/`). It carries its range, attenuation, specular and
 * `area_texture` to the shader and its fog energy to the volumetric fog, and casts its shadow
 * through the positional shadow atlas (`AtlasAreaShadow`). It shows once Godot's LTC tables load.
 */

import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import { visualLayersUserData } from '../../../../r3f/visualLayers';
import type { AreaLight3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { usePhysicalLightUnits, useProjectSettings } from '../../../../r3f/contexts/ProjectSettingsContext';
import { lightColor, lightFogEnergy, lightIntensity, lightShadowOpacity } from '../shared/lightStrength';
import { useLightDistanceFade } from '../shared/lightDistanceFade';
import { lightBakeModeUserData } from '../../../../r3f/lightBakeMode/lightBakeMode';
import { areaLightUserData } from '../../../../r3f/areaLight/areaLightFalloff';
import { fogLightUserData } from '../../../../r3f/fog/fogLightDeclaration';
import { positionalShadowUserData } from '../../../../shaders/shadows/positional/declaration';
import {
  AtlasAreaShadow,
  type AreaShadowLight,
} from '../../../../shaders/shadows/positional/atlasAreaShadow';
import { AREA_LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';
import { positionalShadowDeclaration } from '../../../../shaders/shadows/positional/godotShadowDeclaration';
import { useHeldTexture } from '../../../../r3f/textureAtlas/useHeldTexture';
import {
  areaTextureUserData,
  holdAreaTexture,
  releaseAreaTexture,
} from '../../../../r3f/areaLight/areaLightAtlas';
import { useLtcTexturesSettled } from '../../../../r3f/areaLight/useLtcTexturesSettled';
import { useDrawsEditorOnly } from '../../../../r3f/contexts/EditorHintContext';
import { lightSizeUserData } from '../../../../shaders/shadows/lightSize';
import { surfaceLightUserData } from '../../../../r3f/surfaceLight/surfaceLight';

/** Normalise by area before applying exposure (Godot 4.7.2 light_storage.cpp:1094-1100). */
function areaLightIntensity(properties: AreaLight3DProperties, physical: boolean): number {
  const { x: width, y: height } = properties.area_size;
  const area = width * height;
  const intensity = lightIntensity(properties, 'AreaLight3D', physical);
  return properties.area_normalize_energy && area > 0 ? intensity / area : intensity;
}

/**
 * The `area_texture`, held in the area light atlas while the light shows it. The atlas copies its
 * sRGB view (4.7.2 `texture_storage.cpp:3524`).
 */
const useAreaTexture = (ref: string | undefined) =>
  useHeldTexture(ref, 'decoding', holdAreaTexture, releaseAreaTexture);

/**
 * The falloff and texture the shader reads, the shadow the fitter reads and the energy the fog
 * reads, rebuilt only when one of them changes.
 */
function useAreaLightUserData(properties: AreaLight3DProperties): Record<string, unknown> {
  const {
    layers,
    light_bake_mode,
    light_cull_mask,
    area_range,
    area_attenuation,
    light_specular,
    light_size,
    shadow_blur,
    shadow_normal_bias,
    shadow_caster_mask,
    shadow_bias = AREA_LIGHT_3D_DEFAULTS.shadowBias,
    shadow_transmittance_bias,
  } = properties;
  const texture = useAreaTexture(properties.area_texture);
  const fogEnergy = lightFogEnergy(properties);
  const qualityRadius = useProjectSettings().shadows.positionalQuality.radius;
  return useMemo(
    () => ({
      ...areaLightUserData({ range: area_range, attenuation: area_attenuation, specular: light_specular }),
      ...areaTextureUserData(texture),
      ...positionalShadowUserData(
        positionalShadowDeclaration(
          {
            shadow_blur,
            shadow_normal_bias,
            shadow_caster_mask,
            light_cull_mask,
            shadow_bias,
            shadow_transmittance_bias,
          },
          qualityRadius
        )
      ),
      ...fogLightUserData({ energy: fogEnergy }),
      ...lightBakeModeUserData(light_bake_mode),
      ...visualLayersUserData(layers),
      ...lightSizeUserData(light_size),
      ...surfaceLightUserData({ cullMask: light_cull_mask, lightsSurfaces: true }),
    }),
    [
      layers,
      light_bake_mode,
      light_cull_mask,
      area_range,
      area_attenuation,
      light_specular,
      texture,
      light_size,
      shadow_blur,
      shadow_normal_bias,
      shadow_caster_mask,
      shadow_bias,
      shadow_transmittance_bias,
      qualityRadius,
      fogEnergy,
    ]
  );
}

export function AreaLight3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as AreaLight3DProperties;
  const lightRef = useRef<AreaShadowLight | null>(null);
  const shadow = useMemo(() => new AtlasAreaShadow(), []);
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  const { shadows } = useViewQuality();
  const physical = usePhysicalLightUnits();
  const color = useMemo(() => lightColor(properties, physical), [properties, physical]);
  const intensity = areaLightIntensity(properties, physical);
  const shadowOpacity = lightShadowOpacity(properties);
  useLightDistanceFade(lightRef, properties, { intensity, shadowOpacity });
  const userData = useAreaLightUserData(properties);
  const isLtcLoadSettled = useLtcTexturesSettled();
  const drawsLight = useDrawsEditorOnly(properties.editor_only);

  return (
    <group name={node.name} {...node3dGroupSpread(transform)}>
      <rectAreaLight
        ref={lightRef}
        visible={isLtcLoadSettled && drawsLight}
        color={color}
        intensity={intensity}
        width={properties.area_size.x}
        height={properties.area_size.y}
        castShadow={shadows && properties.shadow_enabled}
        userData={userData}
      >
        <primitive
          object={shadow}
          attach="shadow"
          intensity={shadowOpacity}
          bias={properties.shadow_bias ?? AREA_LIGHT_3D_DEFAULTS.shadowBias}
          range={properties.area_range}
          size={[properties.area_size.x, properties.area_size.y]}
        />
      </rectAreaLight>
      {children}
    </group>
  );
}
