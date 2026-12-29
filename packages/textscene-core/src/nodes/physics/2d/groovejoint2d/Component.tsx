import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { JointNode } from '../shared/JointNode';
import { grooveParts } from '../shared/jointParts';
import type { GrooveJoint2DProperties } from './types';

export function GrooveJoint2D({ node, children }: NodeComponentProps) {
  return (
    <JointNode<GrooveJoint2DProperties> node={node} partsOf={grooveParts}>
      {children}
    </JointNode>
  );
}
