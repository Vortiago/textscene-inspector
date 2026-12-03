import { useCallback, useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import type { Object3D } from 'three';
import { declaredPoses } from '../../../r3f/animation/poseSnapshot';
import {
  applyNodeTransform,
  applyPlacedParts,
  decomposeForR3F,
  placedLocalParts,
} from '../../../r3f/nodeTransform';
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
  const curve = useParentPath3DCurve(props.curvePose === undefined);
  const gizmoVisible = useGizmoDrawn('selected-only');

  const follow = useMemo(
    () => (props.curvePose === undefined ? computeFollowTransform(curve, props) : props.curvePose),
    [curve, props]
  );
  const explicit = props.curvePose === null;
  const file = props.transform;
  const applyPose = useMemo(() => {
    if (follow) return (target: Object3D) => applyNodeTransform(target, follow);
    const parts = explicit ? placedLocalParts(file) : decomposeForR3F(file);
    return (target: Object3D) => applyPlacedParts(target, parts);
  }, [follow, explicit, file]);
  const bind = useCallback(
    (object: Object3D | null) => {
      if (!object) return;
      declaredPoses.set(object, applyPose);
      applyPose(object);
    },
    [applyPose]
  );

  return (
    <group name={node.name} ref={bind}>
      {gizmoVisible ? <FollowCross /> : null}
      {children}
    </group>
  );
}

function FollowCross() {
  return <GizmoLine positions={FOLLOW_CROSS_POSITIONS} color={FOLLOW_COLOR} />;
}
