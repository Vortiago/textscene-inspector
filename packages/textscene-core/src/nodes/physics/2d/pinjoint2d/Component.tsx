import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { JointNode } from '../shared/JointNode';
import { PIN_PARTS } from '../shared/jointParts';

const pinParts = () => PIN_PARTS;

export function PinJoint2D({ node, children }: NodeComponentProps) {
  return (
    <JointNode node={node} partsOf={pinParts}>
      {children}
    </JointNode>
  );
}
