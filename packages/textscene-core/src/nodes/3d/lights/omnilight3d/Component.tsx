/**
 * <OmniLight3D>: a point light with attenuation, in a transform group so the
 * wireframe-sphere helper follows the light.
 */

import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { OmniLight3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { parseColorToHex } from '../../../../utils/colorParser';
import { omniShadowBias } from '../shared/shadowBias';
import { omniLight3DAabb } from '../../../../godot/scene/light';
import { NodeAabb } from '../../../../r3f/components/NodeAabb';
import { PointLightGizmo } from '../shared/lightHelpers';
import { positionalLightRange, usePositionalLight } from '../shared/positionalLight';
import { useOmniProjector } from '../shared/lightProjector';
import { useDrawsEditorOnly } from '../../../../r3f/contexts/EditorHintContext';

export function OmniLight3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as OmniLight3DProperties;
  const lightRef = useRef<THREE.PointLight | null>(null);
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  const color = parseColorToHex(properties.light_color);
  const { distance, shadowNear, shadowFar } = positionalLightRange(properties.omni_range);
  const projector = useOmniProjector(properties.light_projector);
  const { intensity, shadowOpacity, userData } = usePositionalLight(lightRef, properties, projector);
  const aabb = useMemo(() => omniLight3DAabb(properties.omni_range), [properties.omni_range]);
  const drawsLight = useDrawsEditorOnly(properties.editor_only);

  return (
    <group name={node.name} {...node3dGroupSpread(transform)}>
      <NodeAabb aabb={aabb} />
      <pointLight
        ref={lightRef}
        visible={drawsLight}
        color={color}
        intensity={intensity}
        distance={distance}
        decay={properties.omni_attenuation}
        castShadow={properties.shadow_enabled}
        shadow-intensity={shadowOpacity}
        userData={userData}
        shadow-camera-near={shadowNear}
        shadow-camera-far={shadowFar}
        shadow-bias={omniShadowBias(properties.shadow_bias)}
      />
      <PointLightGizmo lightRef={lightRef} />
      {children}
    </group>
  );
}
