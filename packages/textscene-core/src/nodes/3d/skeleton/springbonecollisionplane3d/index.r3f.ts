import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { SpringBoneCollisionPlane3D } from './Component';

// The push on the spring bones is a gap (ADR-0045). The gizmo and the seat on a bone are not.
nodeComponentRegistry.register({
  typeName: 'SpringBoneCollisionPlane3D',
  Component: SpringBoneCollisionPlane3D,
  renderIntent: 'pending',
  scenePass: true,
});
