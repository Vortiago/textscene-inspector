/**
 * <DirectionalLight3D>: a parallel light in a transform group, aimed at a target at local -Z. It
 * declares its shadow to the scene's `<SceneShadowFitter>` and its sun to the sky, by
 * `sky_mode` (`r3f/directionalShadow/directionalShadow.md`).
 */

import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import { visualLayersUserData } from '../../../../r3f/visualLayers';
import * as THREE from 'three';
import type { DirectionalLight3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { DIRECTIONAL_LIGHT_3D_AABB } from '../../../../godot/scene/light';
import { directionalLighting } from './directionalLighting';
import { directionalShadowUserData } from '../../../../shaders/shadows/directional/declaration';
import { directionalShadowDeclaration } from '../../../../shaders/shadows/directional/godotShadowDeclaration';
import { LightWithTarget } from '../shared/lightShared';
import { DirectionalLightGizmo } from '../shared/lightHelpers';
import {
  directionalLightSpecularAmount,
  lightFogEnergy,
  lightColor,
  lightShadowOpacity,
} from '../shared/lightStrength';
import { lightSpecularUserData } from '../../../../r3f/lightSpecular/lightSpecular';
import { lightBakeModeUserData } from '../../../../r3f/lightBakeMode/lightBakeMode';
import { fogLightUserData } from '../../../../r3f/fog/fogLightDeclaration';
import { useDrawsEditorOnly } from '../../../../r3f/contexts/EditorHintContext';
import { useProjectSettings, usePhysicalLightUnits } from '../../../../r3f/contexts/ProjectSettingsContext';
import { projectRenderingMethod } from '../../../../parser/projectSettingsParser';

export function DirectionalLight3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as DirectionalLight3DProperties;
  const lightRef = useRef<THREE.DirectionalLight | null>(null);
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  const { shadows } = useViewQuality();
  const physical = usePhysicalLightUnits();
  const color = useMemo(() => lightColor(properties, physical), [properties, physical]);
  const lighting = useMemo(() => directionalLighting(properties, physical), [properties, physical]);
  const { settings, shadows: shadowSettings } = useProjectSettings();
  const renderingMethod = projectRenderingMethod(settings);
  const qualityRadius = shadowSettings.directionalQuality.radius;
  const shadow = useMemo(
    () =>
      directionalShadowDeclaration(
        shadows ? properties : { ...properties, shadow_enabled: false },
        renderingMethod,
        qualityRadius
      ),
    [properties, renderingMethod, qualityRadius, shadows]
  );
  const fogEnergy = lightFogEnergy(properties);
  const specularAmount = directionalLightSpecularAmount(properties);
  const userData = useMemo(
    () => ({
      ...lighting.userData,
      ...directionalShadowUserData(shadow),
      ...fogLightUserData({ energy: fogEnergy }),
      ...lightSpecularUserData(specularAmount),
      ...lightBakeModeUserData(properties.light_bake_mode),
      ...visualLayersUserData(properties.layers),
    }),
    [lighting, shadow, fogEnergy, specularAmount, properties.light_bake_mode, properties.layers]
  );

  const drawsLight = useDrawsEditorOnly(properties.editor_only);
  return (
    <LightWithTarget
      name={node.name}
      transform={transform}
      aabb={DIRECTIONAL_LIGHT_3D_AABB}
      renderLight={(target) => (
        <>
          <directionalLight
            ref={lightRef}
            visible={drawsLight}
            position={[0, 0, 0]}
            color={color}
            intensity={lighting.intensity}
            // A mode with no split casts nothing, as Godot sets up no shadow map for it.
            castShadow={shadow.sharesAtlas && shadow.splitCount > 0}
            shadow-intensity={lightShadowOpacity(properties)}
            userData={userData}
            target={target}
          />
          <DirectionalLightGizmo lightRef={lightRef} />
        </>
      )}
    >
      {children}
    </LightWithTarget>
  );
}
