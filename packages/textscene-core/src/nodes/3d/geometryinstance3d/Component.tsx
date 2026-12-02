import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { Node3D } from '../../base/node3d/Component';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { boxPlacement } from '../../../r3f/visibilityRange/placements';
import { invisibleBase } from '../../../r3f/invisibleBase';
import { useGeometryInstance } from '../../../r3f/visibilityRange/geometryInstance';
import { FramePoint } from '../../../r3f/components/NodeAabb';

function UndrawnGeometryInstance({ node, children }: NodeComponentProps) {
  const nodeRef = useRef<THREE.Group | null>(null);
  const placement = useMemo(() => boxPlacement(nodeRef, null), []);
  useGeometryInstance(placement);
  return (
    <Node3D node={node} ref={nodeRef}>
      <FramePoint />
      {children}
    </Node3D>
  );
}

export const GeometryInstance3D = invisibleBase(UndrawnGeometryInstance);
