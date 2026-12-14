/**
 * <OmniLight3D>: a point light with attenuation, in a transform group so the
 * wireframe-sphere helper follows the light.
 */

import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { OmniLight3DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../../r3f/nodeTransform';
import { usePhysicalLightUnits } from '../../../../r3f/contexts/ProjectSettingsContext';
import { lightColor } from '../shared/lightStrength';
import { omniShadowBias } from '../../../../shaders/shadows/shadowBias';
import { omniLight3DAabb } from '../../../../godot/scene/light';
import { NodeAabb } from '../../../../r3f/components/NodeAabb';
import { PointLightGizmo } from '../shared/lightHelpers';
import { positionalLightRange, usePositionalLight } from '../shared/positionalLight';
import { useOmniProjector } from '../shared/lightProjector';
import { useDrawsEditorOnly } from '../../../../r3f/contexts/EditorHintContext';
import { useNodesHandler } from '../../../../r3f/canvasRenderer/canvasNodesHandler';
import { OmniShadowMode } from '../../../../godot/scene/light';
import { warnOnce } from '../../../../utils/warnOnce';

export function OmniLight3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as OmniLight3DProperties;
  const lightRef = useRef<THREE.PointLight | null>(null);
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);
  const castsShadow = useViewQuality().shadows && properties.shadow_enabled;
  const physical = usePhysicalLightUnits();
  const color = useMemo(() => lightColor(properties, physical), [properties, physical]);
  const { distance, shadowNear, shadowFar } = positionalLightRange(properties.omni_range);
  const projector = useOmniProjector(properties.light_projector);
  const { intensity, shadowOpacity, userData } = usePositionalLight(
    'OmniLight3D',
    physical,
    lightRef,
    properties,
    projector
  );
  const aabb = useMemo(() => omniLight3DAabb(properties.omni_range), [properties.omni_range]);
  const drawsLight = useDrawsEditorOnly(properties.editor_only);
  useCubeShadowCopy(castsShadow, properties.omni_shadow_mode);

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
        castShadow={castsShadow}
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

/** A cube shadow reaches the atlas through a node material's copy, so its renderer loads the handler. */
function useCubeShadowCopy(enabled: boolean, mode: OmniLight3DProperties['omni_shadow_mode']): void {
  const gl = useThree((state) => state.gl);
  const isCube = (mode ?? OmniShadowMode.CUBE) === OmniShadowMode.CUBE;
  const handler = useNodesHandler(gl, enabled && isCube);
  if (handler === 'failed')
    warnOnce(
      gl,
      'omni cube copy',
      '[Shadow] The node handler did not load, so no omni light casts a Cube shadow'
    );
}
