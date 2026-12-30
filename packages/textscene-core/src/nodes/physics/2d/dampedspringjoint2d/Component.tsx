import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { JointNode } from '../shared/JointNode';
import { dampedSpringParts } from '../shared/jointParts';
import type { DampedSpringJoint2DProperties } from './types';

export function DampedSpringJoint2D({ node, children }: NodeComponentProps) {
  return (
    <JointNode<DampedSpringJoint2DProperties> node={node} partsOf={dampedSpringParts}>
      {children}
    </JointNode>
  );
}
