import { useCallback, useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Object3D } from 'three';
import { publishDeclaredPose, type DeclaredPose } from '../../../r3f/animation/declaredPose';
import {
  applyNodeTransform,
  applyPlacedParts,
  decomposeForR3F,
  updateMatrixWithBasis,
} from '../../../r3f/nodeTransform';
import { GizmoLine } from '../../../r3f/components/GizmoLine';
import { useGizmoDrawn } from '../../../r3f/hooks/useGizmoState';
import { useParentPath3DCurve } from '../../../r3f/contexts/Path3DCurveContext';
import { basisGetScale } from '../../../godot/math/basis';
import { basisGetEulerNormalized, EulerOrder } from '../../../godot/math/euler';
import { basisOfTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { perObject } from '@textscene/utils/perObject';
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
  const applyPose = useMemo<DeclaredPose>(() => {
    const fallback = !follow && !explicit && decomposeForR3F(file);
    return (target, local, basisKeyed) => {
      if (follow && !local) return applyNodeTransform(target, follow);
      const raw = local ?? (explicit || basisKeyed ? file : undefined);
      if (raw) return applyFollowerLocal(raw)(target, basisKeyed);
      if (fallback) applyPlacedParts(target, fallback);
    };
  }, [follow, explicit, file]);
  const bind = useCallback(
    (object: Object3D | null) => {
      if (!object) return;
      publishDeclaredPose(object, applyPose);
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

/** A basis setter reads signed scale and normalised Euler angles from the last explicit local. */
const applyFollowerLocal = perObject((local: Transform3D) => {
  const basis = basisOfTransform3D(local);
  const angles = basisGetEulerNormalized(basis, EulerOrder.YXZ);
  const scale = basisGetScale(basis);
  const fileMatrix = updateMatrixWithBasis(local);
  return (target: Object3D, basisKeyed = false) => {
    const order = target.rotation.order;
    target.position.copy(local.origin);
    target.rotation.set(...angles, 'YXZ');
    target.rotation.reorder(order);
    target.scale.fromArray(scale);
    target.updateMatrix = basisKeyed ? Object3D.prototype.updateMatrix : fileMatrix;
  };
});
