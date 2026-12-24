/**
 * <SpotLight3D>: a cone light aimed at a target. Its SpotLightHelper gizmo
 * shows the angle, range and aim without relying on the illumination.
 */

import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { SpotLight3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { usePhysicalLightUnits, useProjectSettings } from '../../../../r3f/contexts/ProjectSettingsContext';
import { lightColor } from '../shared/lightStrength';
import { godotConePenumbra } from '../../../../r3f/godotLightAttenuation';
import { degToRad } from '../../../../godot/math/math.js';
import { spotShadowBias } from '../../../../shaders/shadows/shadowBias';
import { spotLight3DAabb } from '../../../../godot/scene/light';
import { LightWithTarget } from '../shared/lightShared';
import { SpotLightGizmo } from '../shared/lightHelpers';
import { positionalLightRange, usePositionalLight } from '../shared/positionalLight';
import { useSpotProjector } from '../shared/lightProjector';
import { useDrawsEditorOnly } from '../../../../r3f/contexts/EditorHintContext';

export function SpotLight3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as SpotLight3DProperties;
  const lightRef = useRef<THREE.SpotLight | null>(null);
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  const { shadows } = useViewQuality();
  const physical = usePhysicalLightUnits();
  const color = useMemo(() => lightColor(properties, physical), [properties, physical]);
  const { distance, shadowNear, shadowFar } = positionalLightRange(properties.spot_range);
  const angleRadians = degToRad(properties.spot_angle);
  const aabb = useMemo(
    () => spotLight3DAabb(properties.spot_range, properties.spot_angle),
    [properties.spot_range, properties.spot_angle]
  );
  // `spot_attenuation` is Godot's distance falloff exponent, which three calls decay.
  const decay = properties.spot_attenuation;
  const penumbra = godotConePenumbra(angleRadians, properties.spot_angle_attenuation);
  const projector = useSpotProjector(properties.light_projector);
  const { intensity, shadowOpacity, userData } = usePositionalLight(
    'SpotLight3D',
    physical,
    lightRef,
    properties,
    projector,
    properties.spot_angle_attenuation
  );
  const drawsLight = useDrawsEditorOnly(properties.editor_only);
  const shadowBias = spotShadowBias(properties, useProjectSettings().shadows.positionalQuality.radius);

  return (
    <LightWithTarget
      name={node.name}
      transform={transform}
      aabb={aabb}
      renderLight={(target) => (
        <>
          <spotLight
            ref={lightRef}
            visible={drawsLight}
            position={[0, 0, 0]}
            color={color}
            intensity={intensity}
            distance={distance}
            angle={angleRadians}
            penumbra={penumbra}
            decay={decay}
            castShadow={shadows && properties.shadow_enabled}
            shadow-intensity={shadowOpacity}
            userData={userData}
            shadow-camera-near={shadowNear}
            shadow-camera-far={shadowFar}
            shadow-bias={shadowBias}
            target={target}
          />
          <SpotLightGizmo lightRef={lightRef} />
        </>
      )}
    >
      {children}
    </LightWithTarget>
  );
}
