import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../base/node3d/Component';
import { GizmoLine } from '../../../r3f/components/GizmoLine';
import { useGizmoDrawn } from '../../../r3f/hooks/useGizmoState';
import { useParentPath3DCurve } from '../../../r3f/contexts/Path3DCurveContext';
import { type PathFollow3DProperties } from './types';
import { computeFollowTransform } from './followTransform';

/** Godot editor path-follow handle colour. */
const FOLLOW_COLOR = 0xffa733;

// A small 3-axis cross (extent 0.25) at the follow point.
const FOLLOW_CROSS_POSITIONS = new Float32Array([
  -0.25, 0, 0, 0.25, 0, 0, 0, -0.25, 0, 0, 0.25, 0, 0, 0, -0.25, 0, 0, 0.25,
]);

export function PathFollow3D({ node, children }: NodeComponentProps) {
  const props = node.properties as PathFollow3DProperties;
  const curve = useParentPath3DCurve();
  const gizmoVisible = useGizmoDrawn('selected-only');

  const follow = useMemo(
    () => (props.curvePlaced ? null : computeFollowTransform(curve, props)),
    [curve, props]
  );
  const dot = gizmoVisible ? <FollowCross /> : null;

  if (!follow) {
    return (
      <Node3D node={node}>
        {dot}
        {children}
      </Node3D>
    );
  }

  return (
    <group name={node.name} position={follow.position} quaternion={follow.quaternion} scale={follow.scale}>
      {dot}
      {children}
    </group>
  );
}

function FollowCross() {
  return <GizmoLine positions={FOLLOW_CROSS_POSITIONS} color={FOLLOW_COLOR} />;
}
