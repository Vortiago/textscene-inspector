import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../../base/node3d/Component';
import { readPhysicalBoneSimulator } from './simulatorPose';

nodeComponentRegistry.register({
  typeName: 'PhysicalBoneSimulator3D',
  Component: Node3D,
  // The physics drive of the bones is a gap (ADR-0045). The seat of a bone that does not simulate is not.
  renderIntent: 'pending',
  scenePass: true,
  poseModifier: readPhysicalBoneSimulator,
});
