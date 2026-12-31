import { useMemo } from 'react';
import { invisibleBase } from '../../../../r3f/invisibleBase';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SeatedCollision } from '../springbonecollision3d/SeatedCollision';
import { capsuleGizmoLines } from './gizmoLines';
import type { SpringBoneCollisionCapsule3DProperties } from './types';

export const SpringBoneCollisionCapsule3D = invisibleBase(function SeatedCollisionCapsule({
  node,
  children,
}: NodeComponentProps) {
  const { radius, height, inside } = node.properties as SpringBoneCollisionCapsule3DProperties;
  const lines = useMemo(() => capsuleGizmoLines(radius, height), [radius, height]);
  return (
    <SeatedCollision node={node} lines={lines} inside={inside}>
      {children}
    </SeatedCollision>
  );
});
