import { useMemo } from 'react';
import { invisibleBase } from '../../../../r3f/invisibleBase';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SeatedCollision } from '../springbonecollision3d/SeatedCollision';
import { sphereGizmoLines } from './gizmoLines';
import type { SpringBoneCollisionSphere3DProperties } from './types';

export const SpringBoneCollisionSphere3D = invisibleBase(function SeatedCollisionSphere({
  node,
  children,
}: NodeComponentProps) {
  const { radius, inside } = node.properties as SpringBoneCollisionSphere3DProperties;
  const lines = useMemo(() => sphereGizmoLines(radius), [radius]);
  return (
    <SeatedCollision node={node} lines={lines} inside={inside}>
      {children}
    </SeatedCollision>
  );
});
