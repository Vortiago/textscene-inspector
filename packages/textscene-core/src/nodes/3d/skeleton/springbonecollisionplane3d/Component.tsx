import { invisibleBase } from '../../../../r3f/invisibleBase';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SeatedCollision } from '../springbonecollision3d/SeatedCollision';
import { planeGizmoLines } from './gizmoLines';

const LINES = planeGizmoLines();

export const SpringBoneCollisionPlane3D = invisibleBase(function SeatedCollisionPlane({
  node,
  children,
}: NodeComponentProps) {
  return (
    <SeatedCollision node={node} lines={LINES}>
      {children}
    </SeatedCollision>
  );
});
