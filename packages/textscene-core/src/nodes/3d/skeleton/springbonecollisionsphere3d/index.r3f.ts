import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { SpringBoneCollisionSphere3D } from './Component';

// The push on the spring bones is a gap (ADR-0045). The gizmo and the seat on a bone are not.
nodeComponentRegistry.register({
  typeName: 'SpringBoneCollisionSphere3D',
  Component: SpringBoneCollisionSphere3D,
  renderIntent: 'pending',
  scenePass: true,
});
